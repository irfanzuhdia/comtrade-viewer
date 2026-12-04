"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Loader2, RefreshCw, Trash2, Users, X } from "lucide-react";
import Navbar from "@/components/Navbar";
import { SavedDisturbanceRecord } from "@/lib/comtrade/types";
import { SessionUser, useGoogleSignIn } from "@/lib/client/useGoogleSignIn";

interface AllowedUser {
  id: string;
  email: string;
  role: "super_admin" | "admin" | "member";
  invited_by: string;
}

const ROLE_LABEL = { super_admin: "Super admin", admin: "Admin", member: "Member" } as const;

function GoogleMark() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
    </svg>
  );
}

function HistoryContent() {
  const searchParams = useSearchParams();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [records, setRecords] = useState<SavedDisturbanceRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [recordsError, setRecordsError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [users, setUsers] = useState<AllowedUser[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [userMsg, setUserMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadRecords = useCallback(async () => {
    setLoadingRecords(true);
    setRecordsError(null);
    try {
      const res = await fetch("/api/records");
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Riwayat gagal dimuat.");
      setRecords(json.data ?? []);
    } catch (err) {
      setRecordsError(err instanceof Error ? err.message : "Koneksi ke server terputus.");
    } finally {
      setLoadingRecords(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    const res = await fetch("/api/auth/users");
    const json = await res.json().catch(() => ({}));
    if (res.ok) setUsers(json.data ?? []);
  }, []);

  const onSignedIn = useCallback(
    (u: SessionUser) => {
      setUser(u);
      loadRecords();
      if (u.isAdmin) loadUsers();
    },
    [loadRecords, loadUsers]
  );

  const { signIn, isSigningIn, signInError, isConfigured } = useGoogleSignIn(onSignedIn);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((j) => (j.user ? onSignedIn(j.user) : setUser(null)))
      .catch(() => setUser(null))
      .finally(() => setAuthLoading(false));
  }, [onSignedIn]);

  const urlError = searchParams.get("error");
  const loginError = signInError || (urlError ? `Login gagal (${urlError.slice(0, 40)}).` : null);

  const userAction = async (input: RequestInfo, init: RequestInit, okText?: string) => {
    setUserMsg(null);
    const res = await fetch(input, init);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setUserMsg({ ok: false, text: json.error || "Permintaan gagal." });
      return false;
    }
    if (okText || json.message) setUserMsg({ ok: true, text: okText ?? json.message });
    await loadUsers();
    return true;
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteBusy(true);
    const ok = await userAction("/api/auth/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail.trim() }),
    });
    if (ok) setInviteEmail("");
    setInviteBusy(false);
  };

  const revoke = (u: AllowedUser) => {
    if (!confirm(`Cabut akses ${u.email}?`)) return;
    userAction(`/api/auth/users/${u.id}`, { method: "DELETE" }, `Akses ${u.email} dicabut.`);
  };

  const toggleRole = (u: AllowedUser) =>
    userAction(
      `/api/auth/users/${u.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: u.role === "admin" ? "member" : "admin" }),
      },
      `${u.email} sekarang ${u.role === "admin" ? "member" : "admin"}.`
    );

  if (authLoading) {
    return (
      <div className="flex items-center justify-center gap-3 p-20 text-sm text-slate-400" role="status">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Memeriksa sesi…
      </div>
    );
  }

  if (!user) {
    return (
      <section className="panel mx-auto my-12 max-w-md space-y-5 p-8 text-center">
        <h1 className="text-xl font-semibold text-white">Masuk untuk melihat riwayat</h1>
        <p className="text-sm leading-relaxed text-slate-400">
          Setiap akun hanya melihat rekaman yang ia simpan sendiri. Analisis berkas tetap bisa dilakukan tanpa masuk.
        </p>
        {loginError && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-left text-sm text-red-200" role="alert">
            {loginError}
          </p>
        )}
        {isConfigured ? (
          <button
            type="button"
            onClick={signIn}
            disabled={isSigningIn}
            className="btn w-full bg-white py-3 text-slate-900 hover:bg-slate-100"
          >
            <GoogleMark />
            {isSigningIn ? "Menghubungkan…" : "Masuk dengan Google"}
          </button>
        ) : (
          <p className="rounded-lg border border-slate-700 p-3 text-sm text-slate-400">
            Login Google belum dikonfigurasi di instance ini. Isi <code className="font-mono">NEXT_PUBLIC_GOOGLE_CLIENT_ID</code>{" "}
            di <code className="font-mono">.env.local</code>.
          </p>
        )}
        <Link href="/" className="btn-ghost">
          Kembali ke analisis
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-800 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white">Riwayat rekaman</h1>
          <p className="mt-1 text-sm text-slate-400">
            {user.isAdmin ? "Semua rekaman (mode admin)." : "Rekaman yang Anda simpan."}{" "}
            <span className="font-mono text-slate-500">{records.length} rekaman</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={loadRecords} disabled={loadingRecords} className="btn-secondary">
            <RefreshCw className={`h-4 w-4 ${loadingRecords ? "animate-spin" : ""}`} aria-hidden="true" /> Muat ulang
          </button>
          {user.isAdmin && (
            <button
              type="button"
              onClick={() => {
                setUserMsg(null);
                dialogRef.current?.showModal();
              }}
              className="btn-secondary"
            >
              <Users className="h-4 w-4" aria-hidden="true" /> Pengguna
            </button>
          )}
          <Link href="/" className="btn-primary">
            Analisis berkas baru
          </Link>
        </div>
      </div>

      {recordsError && (
        <p className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-200" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {recordsError}
        </p>
      )}

      <div className="panel overflow-hidden">
        {loadingRecords && records.length === 0 ? (
          <div className="flex items-center justify-center gap-3 p-16 text-sm text-slate-400" role="status">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Memuat riwayat…
          </div>
        ) : records.length === 0 ? (
          <div className="space-y-3 p-16 text-center">
            <p className="font-medium text-slate-200">Belum ada rekaman tersimpan.</p>
            <p className="mx-auto max-w-sm text-sm text-slate-500">
              Buka berkas COMTRADE di halaman Analisis, lalu tekan &ldquo;Simpan & buat tautan&rdquo;.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Daftar rekaman gangguan tersimpan</caption>
              <thead className="border-b border-slate-800 bg-slate-950 text-xs text-slate-400">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Stasiun / IED</th>
                  <th scope="col" className="px-4 py-3 font-medium">Jenis</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Durasi</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">I puncak</th>
                  <th scope="col" className="px-4 py-3 font-medium">Disimpan</th>
                  {user.isAdmin && <th scope="col" className="px-4 py-3 font-medium">Pengunggah</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {records.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <Link href={`/record/${r.id}`} className="font-medium text-white underline-offset-2 hover:underline">
                        {r.station_name}
                      </Link>
                      <div className="text-xs text-slate-500">{r.device_id}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-sm px-2 py-0.5 font-mono text-xs font-semibold ${
                          r.fault_type === "Normal" ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"
                        }`}
                      >
                        {r.fault_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300">
                      {r.fault_duration_ms ? `${Number(r.fault_duration_ms).toFixed(1)} ms` : "–"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300">
                      {r.i_peak_max ? `${Number(r.i_peak_max).toFixed(0)} A` : "–"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-400">
                      {r.created_at ? new Date(r.created_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "–"}
                    </td>
                    {user.isAdmin && <td className="px-4 py-3 text-xs text-slate-400">{r.user_email || "tamu"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {user.isAdmin && (
        <dialog
          ref={dialogRef}
          aria-labelledby="users-title"
          className="w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-slate-800 bg-slate-900 p-0 text-slate-100 backdrop:bg-black/70"
        >
          <div className="space-y-5 p-6">
            <div className="flex items-center justify-between">
              <h2 id="users-title" className="text-base font-semibold text-white">Pengguna</h2>
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Tutup"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={invite} className="space-y-2">
              <label htmlFor="invite-email" className="block text-sm text-slate-300">
                Tambahkan akun Google
              </label>
              <div className="flex gap-2">
                <input
                  id="invite-email"
                  type="email"
                  required
                  autoComplete="off"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="nama@contoh.com"
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-600"
                />
                <button type="submit" disabled={inviteBusy} className="btn-primary">
                  {inviteBusy ? "Menambah…" : "Tambah"}
                </button>
              </div>
            </form>

            <div aria-live="polite">
              {userMsg && <p className={`text-sm ${userMsg.ok ? "text-emerald-300" : "text-red-300"}`}>{userMsg.text}</p>}
            </div>

            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {users.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">{u.email}</p>
                    <p className="text-xs text-slate-500">{ROLE_LABEL[u.role] ?? u.role}</p>
                  </div>
                  {u.role !== "super_admin" && (
                    <div className="flex shrink-0 items-center gap-1">
                      {user.isSuperAdmin && (
                        <button type="button" onClick={() => toggleRole(u)} className="btn-ghost px-2.5 py-1 text-xs">
                          {u.role === "admin" ? "Jadikan member" : "Jadikan admin"}
                        </button>
                      )}
                      {(user.isSuperAdmin || u.role === "member") && (
                        <button
                          type="button"
                          onClick={() => revoke(u)}
                          className="rounded-md p-2 text-slate-500 hover:bg-slate-800 hover:text-red-300"
                          aria-label={`Cabut akses ${u.email}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </dialog>
      )}
    </div>
  );
}

export default function HistoryPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <Suspense fallback={<div className="p-20 text-center text-sm text-slate-400">Memuat…</div>}>
          <HistoryContent />
        </Suspense>
      </main>
    </div>
  );
}
