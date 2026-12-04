import "server-only";
import { NextResponse } from "next/server";
import { StorageError } from "./db";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * Baca body JSON dengan batas ukuran. Route handler App Router tidak membatasi body
 * secara default, jadi tanpa ini satu request bisa memenuhi memori server.
 */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Content-Type harus application/json.");
  }
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, `Payload terlalu besar (maks ${Math.round(maxBytes / 1024)} KB).`);
  }
  if (!req.body) throw new HttpError(400, "Body request kosong.");

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, `Payload terlalu besar (maks ${Math.round(maxBytes / 1024)} KB).`);
    }
    chunks.push(value);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Body bukan JSON yang valid.");
  }
}

// Rate limit sederhana per proses (best effort). Untuk banyak instance, pakai Redis/Upstash.
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (b.resetAt < now) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count++;
  if (bucket.count > limit) {
    throw new HttpError(429, "Terlalu banyak permintaan. Coba lagi beberapa menit lagi.");
  }
}

export function clientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

/** Ubah error menjadi respons JSON tanpa membocorkan stack atau pesan internal. */
export function errorResponse(err: unknown, context: string): NextResponse {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof StorageError) {
    return NextResponse.json({ error: err.message }, { status: 503 });
  }
  console.error(`[${context}]`, err);
  return NextResponse.json({ error: "Terjadi kesalahan di server." }, { status: 500 });
}
