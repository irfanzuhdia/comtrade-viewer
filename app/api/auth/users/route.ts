import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { listAllowedUsers } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session?.isAdmin) {
      return NextResponse.json({ error: "Hanya admin yang dapat melihat daftar pengguna." }, { status: 403 });
    }
    return NextResponse.json({ data: await listAllowedUsers() });
  } catch (err) {
    return errorResponse(err, "users:list");
  }
}
