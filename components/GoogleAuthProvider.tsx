"use client";

import React, { createContext, useContext, useMemo, useRef } from "react";
import { GoogleOAuthProvider, useGoogleLogin } from "@react-oauth/google";

/** Client ID Google bersifat publik, tapi tetap diambil dari env agar tiap deployment memakai miliknya sendiri. */
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
export const isGoogleLoginConfigured = GOOGLE_CLIENT_ID.length > 0;

export interface GoogleLoginHandlers {
  onToken: (accessToken: string) => void;
  onError: (message: string) => void;
}

interface GoogleLoginStarter {
  start: (handlers: GoogleLoginHandlers) => void;
}

const GoogleLoginContext = createContext<GoogleLoginStarter | null>(null);

/** null jika login Google tidak dikonfigurasi. */
export const useGoogleLoginStarter = () => useContext(GoogleLoginContext);

function GoogleLoginBridge({ children }: { children: React.ReactNode }) {
  // Handler milik komponen yang terakhir memanggil start(); diset saat klik, bukan saat render.
  const handlers = useRef<GoogleLoginHandlers | null>(null);
  const login = useGoogleLogin({
    flow: "implicit",
    scope: "openid email",
    onSuccess: ({ access_token }) => handlers.current?.onToken(access_token),
    onError: () => handlers.current?.onError("Login Google dibatalkan atau tidak bisa diselesaikan."),
    onNonOAuthError: () => handlers.current?.onError("Jendela login Google ditutup sebelum selesai."),
  });
  const value = useMemo<GoogleLoginStarter>(
    () => ({
      start(h) {
        handlers.current = h;
        login();
      },
    }),
    [login]
  );
  return <GoogleLoginContext.Provider value={value}>{children}</GoogleLoginContext.Provider>;
}

/**
 * Skrip Google Identity hanya dimuat jika client ID tersedia. Dengan client ID kosong
 * skrip GSI melempar error dan menjatuhkan seluruh halaman.
 */
export default function GoogleAuthProvider({ children }: { children: React.ReactNode }) {
  if (!isGoogleLoginConfigured) return <>{children}</>;
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <GoogleLoginBridge>{children}</GoogleLoginBridge>
    </GoogleOAuthProvider>
  );
}
