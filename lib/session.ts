import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export const SESSION_COOKIE = "comtrade_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam

const MIN_SECRET_LENGTH = 32;

// Secret acak per proses, hanya untuk pengembangan lokal: sesi hilang saat server restart.
let devSecret: string | null = null;

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= MIN_SECRET_LENGTH) return secret;

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `SESSION_SECRET wajib diisi (minimal ${MIN_SECRET_LENGTH} karakter) di lingkungan production.`
    );
  }
  if (!devSecret) devSecret = randomBytes(32).toString("hex");
  return devSecret;
}

function b64url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function sign(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

/** Format token: <base64url(email|expiry)>.<hmac> */
export function createSessionToken(email: string, ttlMs = SESSION_TTL_MS): string {
  const payload = b64url(`${email.trim().toLowerCase()}|${Date.now() + ttlMs}`);
  return `${payload}.${sign(payload)}`;
}

/** Email di dalam token yang valid dan belum kedaluwarsa, atau null. */
export function readSessionToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;

  const payload = token.slice(0, dot);
  const provided = Buffer.from(token.slice(dot + 1), "base64url");
  const expected = Buffer.from(sign(payload), "base64url");

  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null;
  }

  try {
    const [email, expiry] = Buffer.from(payload, "base64url").toString("utf8").split("|");
    if (!email || !expiry) return null;
    if (Number(expiry) < Date.now()) return null;
    return email;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
