import { useContext } from "react";
import { AuthContext, type AuthContextValue } from "./context";

const NO_PROVIDER: AuthContextValue = {
  status: "anonymous",
  user: null,
  sessionEnded: false,
  login: () => Promise.reject(new Error("AuthProvider missing")),
  register: () => Promise.reject(new Error("AuthProvider missing")),
  logout: () => Promise.resolve(),
  updateProfile: () => Promise.reject(new Error("AuthProvider missing")),
  changePassword: () => Promise.reject(new Error("AuthProvider missing")),
};

export function useAuth(): AuthContextValue {
  return useContext(AuthContext) ?? NO_PROVIDER;
}
