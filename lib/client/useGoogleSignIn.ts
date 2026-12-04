"use client";

import { useState } from "react";
import { useGoogleLoginStarter } from "@/components/GoogleAuthProvider";

export interface SessionUser {
  email: string;
  role: "super_admin" | "admin" | "member";
  isAdmin: boolean;
  isSuperAdmin: boolean;
}

/**
 * Login Google (implicit flow). Access token hanya dikirim sekali ke /api/auth/validate,
 * yang memverifikasinya ke Google lalu menerbitkan cookie sesi httpOnly.
 * Token tidak disimpan di localStorage.
 */
export function useGoogleSignIn(onSignedIn: (user: SessionUser) => void) {
  const starter = useGoogleLoginStarter();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  const exchange = async (accessToken: string) => {
    setIsSigningIn(true);
    setSignInError(null);
    try {
      const res = await fetch("/api/auth/validate", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) throw new Error(data.error || "Login Google gagal.");
      onSignedIn(data.user as SessionUser);
    } catch (err) {
      setSignInError(err instanceof Error ? err.message : "Login Google gagal.");
    } finally {
      setIsSigningIn(false);
    }
  };

  const signIn = () => {
    if (!starter) {
      setSignInError("Login Google belum dikonfigurasi (NEXT_PUBLIC_GOOGLE_CLIENT_ID kosong).");
      return;
    }
    setSignInError(null);
    starter.start({ onToken: exchange, onError: setSignInError });
  };

  return { signIn, isSigningIn, signInError, isConfigured: starter !== null };
}
