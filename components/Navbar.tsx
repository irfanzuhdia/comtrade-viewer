"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { History, LogOut, Activity } from "lucide-react";
import type { SessionUser } from "@/lib/client/useGoogleSignIn";

const ROLE_LABEL: Record<SessionUser["role"], string> = {
  super_admin: "Super admin",
  admin: "Admin",
  member: "Member",
};

export default function Navbar() {
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : { user: null }))
      .then((json) => !cancelled && setUser(json.user ?? null))
      .catch(() => !cancelled && setUser(null));
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    if (pathname === "/history") window.location.reload();
  };

  const links = [
    { href: "/", label: "Analisis", icon: Activity, active: pathname === "/" },
    {
      href: "/history",
      label: "Riwayat",
      icon: History,
      active: pathname === "/history" || pathname.startsWith("/record"),
    },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95">
      <nav
        aria-label="Navigasi utama"
        className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8"
      >
        <Link href="/" className="flex items-center gap-2.5 rounded-md" aria-label="COMTRADE Viewer, beranda">
          {/* Tanda: satu siklus sinus di kotak, merujuk layar osiloskop */}
          <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden="true">
            <rect x="1" y="1" width="30" height="30" rx="6" fill="#16191e" stroke="#3a4048" />
            <path d="M4 16h3M25 16h3" stroke="#3a4048" strokeWidth="1.5" />
            <path
              d="M7 16c2.2-9 6.8-9 9 0s6.8 9 9 0"
              fill="none"
              stroke="#45c2d3"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-mono text-sm font-semibold tracking-tight text-slate-100">
            comtrade<span className="text-slate-500">/</span>viewer
          </span>
        </Link>

        <div className="flex items-center gap-1">
          {links.map(({ href, label, icon: Icon, active }) => (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                active ? "bg-slate-800 text-white" : "text-slate-400 hover:bg-slate-900 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{label}</span>
              <span className="sr-only sm:hidden">{label}</span>
            </Link>
          ))}

          {user ? (
            <div className="ml-1 flex items-center gap-1 border-l border-slate-800 pl-2">
              <div className="hidden min-w-0 flex-col items-end leading-tight md:flex">
                <span className="max-w-[200px] truncate text-xs text-slate-200" title={user.email}>
                  {user.email}
                </span>
                <span className="text-[11px] text-slate-500">{ROLE_LABEL[user.role]}</span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-900 hover:text-red-300"
                aria-label={`Keluar dari ${user.email}`}
                title="Keluar"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <Link href="/history" className="btn-secondary ml-1 px-3 py-1.5 text-xs">
              Masuk
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
