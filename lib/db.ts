import "server-only";
import { Pool } from "pg";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { SavedDisturbanceRecord } from "./comtrade/types";

/**
 * Penyimpanan rekaman dan daftar pengguna.
 *
 * - DATABASE_URL terisi  -> PostgreSQL (skema comtrade_reader). Error dilempar ke route,
 *   tidak diam-diam pindah ke file (dulu bisa membuat data terbelah di dua tempat).
 * - DATABASE_URL kosong  -> berkas JSON lokal, hanya untuk demo / pengembangan.
 */

export interface AllowedUser {
  id: string;
  email: string;
  role: "super_admin" | "admin" | "member";
  invited_by: string;
  created_at?: string;
}

export class StorageError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "StorageError";
  }
}

const fallbackFilePath = path.join(process.cwd(), "disturbances_store.json");
const fallbackUsersPath = path.join(process.cwd(), "allowed_users_store.json");

let pool: Pool | null = null;

function getPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;

  if (!pool) {
    const isLocal = /@(localhost|127\.0\.0\.1|\[::1\]|db|postgres)(:\d+)?\//.test(connectionString);
    // Supabase/Neon memakai TLS. Verifikasi sertifikat bisa diwajibkan dengan
    // DATABASE_SSL_REJECT_UNAUTHORIZED=true (butuh CA yang dikenali Node).
    const strict = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === "true";
    pool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      ssl: isLocal ? undefined : { rejectUnauthorized: strict },
    });
    pool.on("error", (err) => console.error("[db] idle client error:", err.message));
  }
  return pool;
}

let initPromise: Promise<void> | null = null;

function ensureSchema(p: Pool): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await p.query(`
        CREATE SCHEMA IF NOT EXISTS comtrade_reader;

        CREATE TABLE IF NOT EXISTS comtrade_reader.disturbances (
          id VARCHAR(64) PRIMARY KEY,
          station_name VARCHAR(255) NOT NULL,
          device_id VARCHAR(255) NOT NULL,
          fault_type VARCHAR(50) NOT NULL,
          confidence DOUBLE PRECISION NOT NULL,
          fault_inception_ms DOUBLE PRECISION DEFAULT 0,
          fault_duration_ms DOUBLE PRECISION DEFAULT 0,
          clearing_time_ms DOUBLE PRECISION DEFAULT 0,
          sampling_rate DOUBLE PRECISION DEFAULT 1000,
          v_sag_min DOUBLE PRECISION DEFAULT 0,
          i_peak_max DOUBLE PRECISION DEFAULT 0,
          features JSONB NOT NULL,
          diagnosis JSONB NOT NULL,
          waveform_data JSONB NOT NULL,
          user_email VARCHAR(255),
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE comtrade_reader.disturbances ADD COLUMN IF NOT EXISTS user_email VARCHAR(255);
        CREATE INDEX IF NOT EXISTS idx_disturbances_created_at ON comtrade_reader.disturbances (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_disturbances_user_email_lower ON comtrade_reader.disturbances (LOWER(user_email));

        CREATE TABLE IF NOT EXISTS comtrade_reader.allowed_users (
          id VARCHAR(64) PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          role VARCHAR(50) NOT NULL DEFAULT 'member',
          invited_by VARCHAR(255) DEFAULT 'system',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      if (adminEmail) {
        await p.query(
          `INSERT INTO comtrade_reader.allowed_users (id, email, role, invited_by)
           VALUES ($1, $2, 'super_admin', 'system')
           ON CONFLICT (email) DO UPDATE SET role = 'super_admin'`,
          [`usr_${randomUUID()}`, adminEmail]
        );
      }
    })().catch((err) => {
      initPromise = null; // coba lagi pada request berikutnya
      throw err;
    });
  }
  return initPromise;
}

/** Jalankan query PostgreSQL; error dibungkus StorageError tanpa membocorkan detail ke client. */
async function withDb<T>(p: Pool, fn: (p: Pool) => Promise<T>): Promise<T> {
  try {
    await ensureSchema(p);
    return await fn(p);
  } catch (err) {
    console.error("[db] query gagal:", err instanceof Error ? err.message : err);
    throw new StorageError("Basis data sedang tidak bisa diakses.", err);
  }
}

// ---------------------------------------------------------------------------
// Penyimpanan berkas JSON (mode demo tanpa DATABASE_URL)
// ---------------------------------------------------------------------------

function readJsonFile<T>(file: string): Record<string, T> {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    console.error(`[db] gagal membaca ${path.basename(file)}:`, err);
  }
  return {};
}

function writeJsonFile<T>(file: string, data: Record<string, T>) {
  // tulis ke file sementara lalu rename agar berkas tidak rusak jika proses terhenti di tengah
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), "utf8");
  fs.renameSync(tmp, file);
}

// ---------------------------------------------------------------------------
// Rekaman gangguan
// ---------------------------------------------------------------------------

const LIST_COLUMNS = `id, station_name, device_id, fault_type, confidence,
  fault_inception_ms, fault_duration_ms, clearing_time_ms,
  sampling_rate, v_sag_min, i_peak_max, user_email, created_at`;

export async function saveDisturbanceToDb(record: SavedDisturbanceRecord): Promise<void> {
  const p = getPool();
  const email = record.user_email?.trim().toLowerCase() || null;

  if (p) {
    await withDb(p, (db) =>
      db.query(
        `INSERT INTO comtrade_reader.disturbances (
          id, station_name, device_id, fault_type, confidence,
          fault_inception_ms, fault_duration_ms, clearing_time_ms,
          sampling_rate, v_sag_min, i_peak_max, features, diagnosis,
          waveform_data, user_email, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())`,
        [
          record.id,
          record.station_name,
          record.device_id,
          record.fault_type,
          record.confidence,
          record.fault_inception_ms,
          record.fault_duration_ms,
          record.clearing_time_ms,
          record.sampling_rate,
          record.v_sag_min,
          record.i_peak_max,
          JSON.stringify(record.features),
          JSON.stringify(record.diagnosis),
          JSON.stringify(record.waveform_data),
          email,
        ]
      )
    );
    return;
  }

  const store = readJsonFile<SavedDisturbanceRecord>(fallbackFilePath);
  store[record.id] = { ...record, user_email: email ?? undefined, created_at: new Date().toISOString() };
  writeJsonFile(fallbackFilePath, store);
}

export async function getDisturbanceByIdFromDb(id: string): Promise<SavedDisturbanceRecord | null> {
  const p = getPool();
  if (p) {
    const res = await withDb(p, (db) =>
      db.query("SELECT * FROM comtrade_reader.disturbances WHERE id = $1 LIMIT 1", [id])
    );
    return (res.rows[0] as SavedDisturbanceRecord) ?? null;
  }
  return readJsonFile<SavedDisturbanceRecord>(fallbackFilePath)[id] ?? null;
}

export async function listDisturbancesFromDb(options: {
  userEmail?: string;
  isAdmin: boolean;
}): Promise<SavedDisturbanceRecord[]> {
  const p = getPool();
  const email = options.userEmail?.trim().toLowerCase();

  if (p) {
    const filter = !options.isAdmin && email;
    const res = await withDb(p, (db) =>
      db.query(
        `SELECT ${LIST_COLUMNS} FROM comtrade_reader.disturbances
         ${filter ? "WHERE LOWER(user_email) = $1" : ""}
         ORDER BY created_at DESC LIMIT 100`,
        filter ? [email] : []
      )
    );
    return res.rows as SavedDisturbanceRecord[];
  }

  let list = Object.values(readJsonFile<SavedDisturbanceRecord>(fallbackFilePath));
  if (!options.isAdmin && email) {
    list = list.filter((item) => (item.user_email || "").toLowerCase() === email);
  }
  return list
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
    .slice(0, 100)
    // daftar tidak perlu gelombang, fitur, dan diagnosis lengkap
    .map((item) => {
      const rest: Partial<SavedDisturbanceRecord> = { ...item };
      delete rest.waveform_data;
      delete rest.features;
      delete rest.diagnosis;
      return rest as SavedDisturbanceRecord;
    });
}

// ---------------------------------------------------------------------------
// Pengguna
// ---------------------------------------------------------------------------

export async function getAllowedUserByEmail(email: string): Promise<AllowedUser | null> {
  const clean = email.trim().toLowerCase();
  const p = getPool();
  if (p) {
    const res = await withDb(p, (db) =>
      db.query("SELECT * FROM comtrade_reader.allowed_users WHERE LOWER(email) = $1 LIMIT 1", [clean])
    );
    return (res.rows[0] as AllowedUser) ?? null;
  }
  return Object.values(readJsonFile<AllowedUser>(fallbackUsersPath)).find((u) => u.email === clean) ?? null;
}

export async function addAllowedUser(
  email: string,
  role: AllowedUser["role"],
  invitedBy: string
): Promise<AllowedUser> {
  const clean = email.trim().toLowerCase();
  const id = `usr_${randomUUID()}`;
  const p = getPool();

  if (p) {
    // Peran super_admin tidak pernah diturunkan lewat undangan.
    const res = await withDb(p, (db) =>
      db.query(
        `INSERT INTO comtrade_reader.allowed_users (id, email, role, invited_by, created_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (email) DO UPDATE SET role = CASE
           WHEN comtrade_reader.allowed_users.role = 'super_admin' THEN 'super_admin'
           ELSE EXCLUDED.role END
         RETURNING *`,
        [id, clean, role, invitedBy]
      )
    );
    return res.rows[0] as AllowedUser;
  }

  const users = readJsonFile<AllowedUser>(fallbackUsersPath);
  const existing = Object.values(users).find((u) => u.email === clean);
  if (existing) return existing;
  const user: AllowedUser = { id, email: clean, role, invited_by: invitedBy, created_at: new Date().toISOString() };
  users[id] = user;
  writeJsonFile(fallbackUsersPath, users);
  return user;
}

export async function updateUserRole(
  id: string,
  role: "admin" | "member"
): Promise<{ success: boolean; data?: AllowedUser; error?: string }> {
  const p = getPool();
  if (p) {
    const res = await withDb(p, (db) =>
      db.query(
        `UPDATE comtrade_reader.allowed_users SET role = $1
         WHERE id = $2 AND role <> 'super_admin' RETURNING *`,
        [role, id]
      )
    );
    if (res.rows.length === 0) {
      return { success: false, error: "Pengguna tidak ditemukan atau berstatus super admin." };
    }
    return { success: true, data: res.rows[0] as AllowedUser };
  }

  const users = readJsonFile<AllowedUser>(fallbackUsersPath);
  const user = users[id];
  if (!user || user.role === "super_admin") {
    return { success: false, error: "Pengguna tidak ditemukan atau berstatus super admin." };
  }
  user.role = role;
  writeJsonFile(fallbackUsersPath, users);
  return { success: true, data: user };
}

export async function listAllowedUsers(): Promise<AllowedUser[]> {
  const p = getPool();
  if (p) {
    const res = await withDb(p, (db) =>
      db.query(
        "SELECT id, email, role, invited_by, created_at FROM comtrade_reader.allowed_users ORDER BY created_at ASC LIMIT 500"
      )
    );
    return res.rows as AllowedUser[];
  }
  return Object.values(readJsonFile<AllowedUser>(fallbackUsersPath));
}

export async function removeAllowedUser(id: string): Promise<boolean> {
  const p = getPool();
  if (p) {
    const res = await withDb(p, (db) =>
      db.query("DELETE FROM comtrade_reader.allowed_users WHERE id = $1 AND role <> 'super_admin'", [id])
    );
    return (res.rowCount ?? 0) > 0;
  }

  const users = readJsonFile<AllowedUser>(fallbackUsersPath);
  if (!users[id] || users[id].role === "super_admin") return false;
  delete users[id];
  writeJsonFile(fallbackUsersPath, users);
  return true;
}
