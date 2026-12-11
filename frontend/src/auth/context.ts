import { createContext } from "react";
import type { AuthUser, LoginIn, PasswordChangeIn, ProfileIn, RegisterIn } from "@/types/api";

export type AuthStatus = "loading" | "authenticated" | "anonymous";

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  /** True after the server ended the session (expired or signed out elsewhere). */
  sessionEnded: boolean;
  login: (data: LoginIn) => Promise<AuthUser>;
  register: (data: RegisterIn) => Promise<AuthUser>;
  logout: () => Promise<void>;
  updateProfile: (data: ProfileIn) => Promise<AuthUser>;
  /** Changes the password; other devices are signed out, this browser stays signed in. */
  changePassword: (data: PasswordChangeIn) => Promise<AuthUser>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
