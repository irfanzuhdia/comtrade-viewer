"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-6">
      <p className="eyebrow">Terjadi kesalahan</p>
      <h1 className="text-2xl font-semibold text-white">Halaman ini gagal ditampilkan.</h1>
      <p className="text-sm leading-relaxed text-slate-400">
        Coba muat ulang. Jika terjadi saat membuka berkas, kemungkinan formatnya tidak biasa. Berkas Anda tidak
        dikirim ke mana pun.
        {error.digest && <span className="mt-2 block font-mono text-xs text-slate-500">Kode: {error.digest}</span>}
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={reset} className="btn-primary">
          Coba lagi
        </button>
        <Link href="/" className="btn-ghost">
          Ke beranda
        </Link>
      </div>
    </main>
  );
}
