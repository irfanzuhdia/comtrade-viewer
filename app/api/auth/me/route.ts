import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    return NextResponse.json({ user: await getCurrentSession() });
  } catch (err) {
    return errorResponse(err, "auth:me");
  }
}
