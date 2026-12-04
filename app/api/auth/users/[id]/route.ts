import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { listAllowedUsers, removeAllowedUser, updateUserRole } from "@/lib/db";
import { errorResponse, HttpError, readJsonBody } from "@/lib/http";

export const runtime = "nodejs";

const USER_ID_PATTERN = /^usr_[A-Za-z0-9_-]{4,64}$/;

async function resolveId(params: Promise<{ id: string }>): Promise<string> {
  const { id } = await params;
  if (!USER_ID_PATTERN.test(id)) throw new HttpError(400, "ID pengguna tidak valid.");
  return id;
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getCurrentSession();
    if (!session?.isAdmin) throw new HttpError(403, "Hanya admin yang dapat mencabut akses pengguna.");

    const id = await resolveId(params);
    const target = (await listAllowedUsers()).find((u) => u.id === id);
    if (!target) throw new HttpError(404, "Pengguna tidak ditemukan.");
    // Admin biasa hanya boleh mencabut member; mencabut admin lain wewenang super admin.
    if (target.role !== "member" && !session.isSuperAdmin) {
      throw new HttpError(403, "Hanya super admin yang dapat mencabut akses admin.");
    }
    if (!(await removeAllowedUser(id))) {
      throw new HttpError(400, "Akun super admin tidak dapat dihapus.");
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    return errorResponse(err, "users:delete");
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getCurrentSession();
    if (!session?.isSuperAdmin) throw new HttpError(403, "Hanya super admin yang berhak mengubah peran.");

    const id = await resolveId(params);
    const body = (await readJsonBody(req, 1024)) as { role?: unknown };
    if (body?.role !== "admin" && body?.role !== "member") {
      throw new HttpError(400, "Peran tidak valid. Pilihan: admin atau member.");
    }

    const result = await updateUserRole(id, body.role);
    if (!result.success) throw new HttpError(400, result.error ?? "Gagal memperbarui peran.");
    return NextResponse.json({ success: true, data: result.data });
  } catch (err) {
    return errorResponse(err, "users:patch");
  }
}
