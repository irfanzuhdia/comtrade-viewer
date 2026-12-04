import { NextRequest, NextResponse } from "next/server";
import { getAllowedUserByEmail, addAllowedUser } from "@/lib/db";
import { getSessionForEmail, isSuperAdminEmail } from "@/lib/auth";
import { clientIp, errorResponse, rateLimit } from "@/lib/http";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSessionToken,
  sessionCookieOptions,
} from "@/lib/session";

export const runtime = "nodejs";

interface TokenInfo {
  aud?: string;
  azp?: string;
  email?: string;
  email_verified?: string | boolean;
  expires_in?: string | number;
}

/**
 * Verifikasi access token Google lewat endpoint tokeninfo.
 * Token wajib diterbitkan untuk client ID aplikasi ini (cek `aud`/`azp`) dan emailnya
 * sudah diverifikasi Google. Tanpa cek audiens, token dari aplikasi lain bisa dipakai login.
 */
async function verifyGoogleAccessToken(
  accessToken: string,
  clientId: string
): Promise<string | null> {
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
    { cache: "no-store", signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) return null;

  const info = (await res.json()) as TokenInfo;
  if (info.aud !== clientId && info.azp !== clientId) return null;
  if (info.expires_in != null && Number(info.expires_in) <= 0) return null;
  if (!(info.email_verified === true || info.email_verified === "true")) return null;
  return info.email ? info.email.trim().toLowerCase() : null;
}

export async function POST(request: NextRequest) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json(
      { error: "Login Google belum dikonfigurasi di server ini." },
      { status: 503 }
    );
  }

  try {
    // Setiap percobaan login memanggil Google; batasi per IP.
    rateLimit(`auth:${clientIp(request)}`, 20, 10 * 60 * 1000);
  } catch (err) {
    return errorResponse(err, "auth:validate");
  }

  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!bearer || bearer.length > 4096) {
    return NextResponse.json({ error: "Token Google tidak disertakan." }, { status: 400 });
  }

  let email: string | null;
  try {
    email = await verifyGoogleAccessToken(bearer, clientId);
  } catch (err) {
    console.error("[auth] Gagal menghubungi Google tokeninfo:", err);
    return NextResponse.json(
      { error: "Tidak bisa memverifikasi akun ke Google. Coba lagi sebentar lagi." },
      { status: 502 }
    );
  }

  if (!email) {
    return NextResponse.json(
      { error: "Token Google tidak valid atau sudah kedaluwarsa.", code: "SESSION_EXPIRED" },
      { status: 401 }
    );
  }

  try {
    // Registrasi terbuka: setiap akun Google yang emailnya terverifikasi menjadi member.
    if (!(await getAllowedUserByEmail(email))) {
      const superAdmin = isSuperAdminEmail(email);
      await addAllowedUser(
        email,
        superAdmin ? "super_admin" : "member",
        superAdmin ? "system" : "self_registration"
      );
    }

    const user = await getSessionForEmail(email);
    const response = NextResponse.json({ success: true, user });
    response.cookies.set(
      SESSION_COOKIE,
      createSessionToken(email),
      sessionCookieOptions(Math.floor(SESSION_TTL_MS / 1000))
    );
    return response;
  } catch (err) {
    console.error("[auth] Gagal membuat sesi:", err);
    return NextResponse.json({ error: "Login gagal karena kesalahan server." }, { status: 500 });
  }
}
