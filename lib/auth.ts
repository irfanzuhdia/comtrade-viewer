import "server-only";
import { cookies } from "next/headers";
import { getAllowedUserByEmail } from "./db";
import { SESSION_COOKIE, readSessionToken } from "./session";

export type UserRole = "super_admin" | "admin" | "member";

export interface SessionData {
  email: string;
  role: UserRole;
  isAdmin: boolean;
  isSuperAdmin: boolean;
}

/** Email super admin diambil dari env ADMIN_EMAIL, tidak pernah ditulis di kode. */
export function getSuperAdminEmail(): string | null {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return email ? email : null;
}

export function isSuperAdminEmail(email: string): boolean {
  const admin = getSuperAdminEmail();
  return admin !== null && email.trim().toLowerCase() === admin;
}

export async function getSessionForEmail(email: string): Promise<SessionData> {
  if (isSuperAdminEmail(email)) {
    return { email, role: "super_admin", isAdmin: true, isSuperAdmin: true };
  }

  const user = await getAllowedUserByEmail(email);
  const role: UserRole = user?.role === "admin" ? "admin" : "member";
  return {
    email: user?.email ?? email,
    role,
    isAdmin: role === "admin",
    isSuperAdmin: false,
  };
}

export async function getCurrentSession(): Promise<SessionData | null> {
  const cookieStore = await cookies();
  const email = readSessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  if (!email) return null;
  return getSessionForEmail(email);
}
