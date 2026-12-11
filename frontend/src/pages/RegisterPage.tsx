import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthCard, PasswordHintList, PasswordInput } from "@/components/auth/AuthCard";
import { useAuth } from "@/auth/useAuth";
import { api } from "@/services/api/endpoints";
import { ApiError } from "@/services/api/client";
import { MIN_PASSWORD } from "@/auth/passwordHints";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

type Field = "name" | "email" | "password" | "confirm" | "invite";

export function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const config = useQuery({ queryKey: ["auth-config"], queryFn: api.authConfig, staleTime: 60_000 });
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "", invite: "" });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Create account · English Coach AI";
    return () => {
      document.title = "English Coach AI";
    };
  }, []);

  if (auth.status === "authenticated") return <Navigate to="/" replace />;

  const mode = config.data?.registration_mode;
  const set = (key: Field) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function validate() {
    const errs: Partial<Record<Field, string>> = {};
    if (!form.name.trim()) errs.name = "Enter your name.";
    if (!EMAIL_RE.test(form.email.trim())) errs.email = "Enter a valid email address, like name@example.com.";
    if (form.password.length < MIN_PASSWORD) errs.password = `Use at least ${MIN_PASSWORD} characters.`;
    if (form.confirm !== form.password) errs.confirm = "The passwords don't match.";
    if (mode === "invite" && !form.invite.trim()) errs.invite = "Enter the invite code you received.";
    return errs;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      await auth.register({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        invite_code: mode === "invite" ? form.invite.trim() : undefined,
        remember: false,
      });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  if (mode === "closed") {
    return (
      <AuthCard title="Create an account">
        <Alert tone="info">New accounts are created by the person who runs this app. Ask them for an account.</Alert>
        <p className="mt-4 text-sm">
          <Link to="/login" className="font-medium text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
      </AuthCard>
    );
  }

  const fieldProps = (key: Field) => ({
    id: key,
    value: form[key],
    onChange: set(key),
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? `${key}-error` : undefined,
  });
  const fieldError = (key: Field) =>
    errors[key] && (
      <p id={`${key}-error`} className="text-xs text-danger">
        {errors[key]}
      </p>
    );

  return (
    <AuthCard title="Create your account" subtitle="Start building your English communication skills.">
      {error && (
        <Alert tone="error" className="mb-4">
          {error}
        </Alert>
      )}
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="name">Full name</Label>
          <Input autoComplete="name" maxLength={120} {...fieldProps("name")} autoFocus />
          {fieldError("name")}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input type="email" autoComplete="email" inputMode="email" maxLength={254} {...fieldProps("email")} />
          {fieldError("email")}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">Password</Label>
          <PasswordInput autoComplete="new-password" maxLength={128} {...fieldProps("password")} />
          {fieldError("password")}
          <PasswordHintList password={form.password} email={form.email} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="confirm">Confirm password</Label>
          <PasswordInput autoComplete="new-password" maxLength={128} {...fieldProps("confirm")} />
          {fieldError("confirm")}
        </div>
        {mode === "invite" && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="invite">Invite code</Label>
            <Input autoComplete="off" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" maxLength={100} {...fieldProps("invite")} />
            {fieldError("invite")}
          </div>
        )}
        <Button type="submit" size="lg" disabled={busy || !mode}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
