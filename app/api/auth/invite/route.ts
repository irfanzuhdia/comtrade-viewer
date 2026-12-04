import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { addAllowedUser } from "@/lib/db";
import { errorResponse, HttpError, readJsonBody } from "@/lib/http";

export const runtime = "nodejs";

const isValidEmail = (email: string) =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export async function POST(req: Request) {
  try {
    const session = await getCurrentSession();
    if (!session?.isAdmin) {
      throw new HttpError(403, "Akses ditolak: hanya admin yang bisa mendaftarkan pengguna baru.");
    }

    const body = (await readJsonBody(req, 4 * 1024)) as { email?: unknown };
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!isValidEmail(email)) throw new HttpError(400, "Format email tidak valid.");

    const user = await addAllowedUser(email, "member", session.email);
    return NextResponse.json({
      success: true,
      message: `${email} sudah ada di daftar pengguna.`,
      user,
    });
  } catch (err) {
    return errorResponse(err, "invite");
  }
}
