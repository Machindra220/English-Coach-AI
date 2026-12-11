import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthCard, PasswordInput } from "@/components/auth/AuthCard";
import { useAuth } from "@/auth/useAuth";
import { safeNextPath } from "@/auth/redirect";
import { api } from "@/services/api/endpoints";
import { ApiError } from "@/services/api/client";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const config = useQuery({ queryKey: ["auth-config"], queryFn: api.authConfig, staleTime: 60_000 });

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [fieldError, setFieldError] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Sign in · English Coach AI";
    return () => {
      document.title = "English Coach AI";
    };
  }, []);

  if (auth.status === "authenticated") return <Navigate to={next} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: typeof fieldError = {};
    if (!EMAIL_RE.test(email.trim())) errs.email = "Enter a valid email address.";
    if (!password) errs.password = "Enter your password.";
    setFieldError(errs);
    if (errs.email || errs.password) return;
    setBusy(true);
    setError(null);
    try {
      await auth.login({ email: email.trim(), password, remember });
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  const mode = config.data?.registration_mode;
  const expired = params.get("reason") === "expired" || auth.sessionEnded;

  return (
    <AuthCard title="Sign in" subtitle="Welcome back. Continue your English practice.">
      {expired && !error && (
        <Alert tone="info" className="mb-4">
          Your session ended. Please sign in again.
        </Alert>
      )}
      {config.data?.needs_setup && (
        <Alert tone="warning" title="No account yet" className="mb-4">
          Create the first account on the computer running the app: in the <code>backend</code> folder run{" "}
          <code>python -m scripts.create_user --email you@example.com --claim-existing</code> (keeps your existing data) or with{" "}
          <code>--name "Your Name"</code> for a fresh start.
        </Alert>
      )}
      {error && (
        <Alert tone="error" className="mb-4">
          {error}
        </Alert>
      )}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!fieldError.email}
            aria-describedby={fieldError.email ? "email-error" : undefined}
            autoFocus
          />
          {fieldError.email && (
            <p id="email-error" className="text-xs text-danger">
              {fieldError.email}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!fieldError.password}
            aria-describedby={fieldError.password ? "password-error" : undefined}
          />
          {fieldError.password && (
            <p id="password-error" className="text-xs text-danger">
              {fieldError.password}
            </p>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Remember me for 30 days
        </label>
        <Button type="submit" size="lg" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <p className="mt-4 text-xs text-muted-foreground">Forgot your password? Ask the person who runs this app to reset it for you.</p>
      {mode && mode !== "closed" && (
        <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
          New here?{" "}
          <Link to="/register" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
          {mode === "invite" && " (you need an invite code)"}
        </p>
      )}
    </AuthCard>
  );
}
