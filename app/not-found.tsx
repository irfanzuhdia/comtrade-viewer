import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-6">
      <p className="eyebrow">404</p>
      <h1 className="text-2xl font-semibold text-white">Halaman tidak ditemukan.</h1>
      <p className="text-sm text-slate-400">Tautannya mungkin salah ketik atau rekamannya sudah tidak ada.</p>
      <Link href="/" className="btn-primary self-start">
        Ke beranda
      </Link>
    </main>
  );
}
