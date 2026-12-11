import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "./useAuth";
import { loginPathFor } from "./redirect";

/**
 * Shows its children only to a signed-in user. Until the backend has answered "who am I?",
 * a neutral loading screen is shown, so protected pages never flash for a signed-out visitor.
 * (The backend checks the login on every API call as well; this only decides what to show.)
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, sessionEnded } = useAuth();
  const location = useLocation();
  if (status === "loading") {
    return (
      <div className="flex h-full items-center justify-center" role="status" aria-label="Checking your sign-in">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (status === "anonymous") {
    return <Navigate to={loginPathFor(location.pathname, location.search, sessionEnded ? "expired" : undefined)} replace />;
  }
  return <>{children}</>;
}
