import { NextResponse } from "next/server";
import { getDisturbanceByIdFromDb } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { RECORD_ID_PATTERN } from "@/lib/validation";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!RECORD_ID_PATTERN.test(id)) {
      return NextResponse.json({ error: "Format ID rekaman tidak valid." }, { status: 400 });
    }

    const record = await getDisturbanceByIdFromDb(id);
    if (!record) {
      return NextResponse.json({ error: "Rekaman tidak ditemukan." }, { status: 404 });
    }

    // Tautan rekaman bisa dibagikan, tetapi email pengunggah hanya untuk pemilik dan admin.
    const session = await getCurrentSession();
    const isOwner = !!session && session.email === record.user_email?.toLowerCase();
    const { user_email, ...publicRecord } = record;
    const data = session?.isAdmin || isOwner ? { ...publicRecord, user_email } : publicRecord;

    return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err, "records:get");
  }
}
