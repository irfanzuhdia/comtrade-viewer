import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { saveDisturbanceToDb, listDisturbancesFromDb } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth";
import { clientIp, errorResponse, HttpError, rateLimit, readJsonBody } from "@/lib/http";
import { MAX_RECORD_BYTES, parseRecordPayload, ValidationError } from "@/lib/validation";

export const runtime = "nodejs";

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: "Masuk dulu untuk melihat riwayat rekaman." }, { status: 401 });
    }
    const data = await listDisturbancesFromDb({ userEmail: session.email, isAdmin: session.isAdmin });
    return NextResponse.json({ data });
  } catch (err) {
    return errorResponse(err, "records:list");
  }
}

export async function POST(req: Request) {
  try {
    const session = await getCurrentSession();
    // Tamu boleh menyimpan (tautan langsung), tapi dibatasi lebih ketat.
    rateLimit(`records:${session?.email ?? clientIp(req)}`, session ? 60 : 15, 10 * 60 * 1000);

    const body = await readJsonBody(req, MAX_RECORD_BYTES);
    let payload;
    try {
      payload = parseRecordPayload(body);
    } catch (err) {
      if (err instanceof ValidationError) throw new HttpError(422, err.message);
      throw err;
    }

    // ID dibuat server dan tidak bisa ditebak, karena tautan rekaman bisa dibuka siapa pun yang memilikinya.
    const id = `rec_${randomUUID()}`;
    await saveDisturbanceToDb({ ...payload, id, user_email: session?.email });

    return NextResponse.json({ success: true, id, shareUrl: `/record/${id}` }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "records:create");
  }
}
