import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AuthUser, LoginIn, PasswordChangeIn, ProfileIn, RegisterIn } from "@/types/api";
import { api } from "@/services/api/endpoints";
import { AUTH_EXPIRED_EVENT, ApiError, setCsrfToken } from "@/services/api/client";
import { AuthContext, type AuthContextValue, type AuthStatus } from "./context";

/**
 * Knows who is signed in. The login itself lives in an HttpOnly cookie that this code can't read;
 * we only ask the backend "who am I?" (GET /api/auth/me). Nothing about the login is kept in
 * localStorage or sessionStorage.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const statusRef = useRef<AuthStatus>("loading");
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const signedIn = useCallback((me: AuthUser) => {
    setCsrfToken(me.csrf_token ?? null);
    setUser({ id: me.id, name: me.name, email: me.email });
    setStatus("authenticated");
  }, []);

  const signedOut = useCallback(
    (ended: boolean) => {
      setCsrfToken(null);
      setUser(null);
      setStatus("anonymous");
      setSessionEnded(ended);
      // Drop every cached response, so the next person on this browser sees nothing of the last one.
      // Skipped on the very first check: nothing private is cached yet, and clearing would also
      // drop the sign-in page's own settings (registration mode) while it is showing.
      if (statusRef.current !== "loading") queryClient.clear();
    },
    [queryClient],
  );

  const check = useCallback(async () => {
    try {
      signedIn(await api.me());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) signedOut(false);
      else {
        // Backend unreachable: treat as signed out (pages need the backend anyway).
        setUser(null);
        setStatus("anonymous");
      }
    }
  }, [signedIn, signedOut]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    const onExpired = () => {
      if (statusRef.current === "authenticated") signedOut(true);
    };
    // A page restored from the back/forward cache may show data from before a logout: re-check.
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void check();
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [check, signedOut]);

  const login = useCallback(
    async (data: LoginIn) => {
      const me = await api.login(data);
      queryClient.clear();
      setSessionEnded(false);
      signedIn(me);
      return me;
    },
    [queryClient, signedIn],
  );

  const register = useCallback(
    async (data: RegisterIn) => {
      const me = await api.register(data);
      queryClient.clear();
      setSessionEnded(false);
      signedIn(me);
      return me;
    },
    [queryClient, signedIn],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      signedOut(false);
    }
  }, [signedOut]);

  const updateProfile = useCallback(
    async (data: ProfileIn) => {
      const me = await api.updateMe(data);
      signedIn(me);
      return me;
    },
    [signedIn],
  );

  const changePassword = useCallback(
    async (data: PasswordChangeIn) => {
      // The server issues a new session cookie and CSRF token for this browser.
      const me = await api.changePassword(data);
      signedIn(me);
      return me;
    },
    [signedIn],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, sessionEnded, login, register, logout, updateProfile, changePassword }),
    [status, user, sessionEnded, login, register, logout, updateProfile, changePassword],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
