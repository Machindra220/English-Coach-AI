import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { KeyRound, Loader2, LogOut, UserRound } from "lucide-react";
import { Alert } from "@/components/Alert";
import { PageContainer, PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordHintList, PasswordInput } from "@/components/auth/AuthCard";
import { MIN_PASSWORD } from "@/auth/passwordHints";
import { useAuth } from "@/auth/useAuth";
import { ApiError } from "@/services/api/client";

function errorText(err: unknown) {
  return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
}

function ProfileCard() {
  const { user, updateProfile } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (!user) return null;
  const trimmed = name.trim().replace(/\s+/g, " ");
  const unchanged = trimmed === user.name;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmed) {
      setMessage({ tone: "error", text: "Enter your name." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const me = await updateProfile({ name: trimmed });
      setName(me.name);
      setMessage({ tone: "success", text: "Your name was saved." });
    } catch (err) {
      setMessage({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2">
          <UserRound className="size-4 text-primary" /> Profile
        </CardTitle>
        <CardDescription>How the app greets you.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="account-name">Name</Label>
            <Input id="account-name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="account-email">Email</Label>
            <Input id="account-email" type="email" value={user.email} readOnly aria-describedby="account-email-help" className="bg-muted/50" />
            <p id="account-email-help" className="text-xs text-muted-foreground">
              Your email is your sign-in name. To change it, ask the person who runs this app.
            </p>
          </div>
          <div>
            <Button type="submit" disabled={busy || unchanged}>
              {busy && <Loader2 className="animate-spin" />}
              Save name
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

const EMPTY = { current: "", next: "", confirm: "" };

function PasswordCard() {
  const { user, changePassword } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof typeof EMPTY, string>>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (!user) return null;

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const fieldError = (key: keyof typeof EMPTY) =>
    fieldErrors[key] ? (
      <p id={`pw-${key}-error`} className="text-xs text-danger">
        {fieldErrors[key]}
      </p>
    ) : null;
  const aria = (key: keyof typeof EMPTY) => ({
    "aria-invalid": !!fieldErrors[key],
    "aria-describedby": fieldErrors[key] ? `pw-${key}-error` : undefined,
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: typeof fieldErrors = {};
    if (!form.current) errs.current = "Enter your current password.";
    if (form.next.length < MIN_PASSWORD) errs.next = `Use at least ${MIN_PASSWORD} characters.`;
    else if (form.next === form.current) errs.next = "Choose a password different from your current one.";
    if (form.confirm !== form.next) errs.confirm = "The passwords don't match.";
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setMessage(null);
    try {
      await changePassword({ current_password: form.current, new_password: form.next });
      setForm(EMPTY);
      setMessage({ tone: "success", text: "Password changed. You stay signed in here; other devices were signed out." });
    } catch (err) {
      if (err instanceof ApiError && err.code === "wrong_password") setFieldErrors({ current: err.message });
      else if (err instanceof ApiError && err.code === "weak_password") setFieldErrors({ next: err.message });
      else setMessage({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2">
          <KeyRound className="size-4 text-primary" /> Change password
        </CardTitle>
        <CardDescription>After the change, every other device where you are signed in is signed out.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          {/* Lets password managers link the new password to the right account. */}
          <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pw-current">Current password</Label>
            <PasswordInput id="pw-current" autoComplete="current-password" maxLength={256} value={form.current} onChange={set("current")} {...aria("current")} />
            {fieldError("current")}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pw-next">New password</Label>
            <PasswordInput id="pw-next" autoComplete="new-password" maxLength={128} value={form.next} onChange={set("next")} {...aria("next")} />
            {fieldError("next")}
            <PasswordHintList password={form.next} email={user.email} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pw-confirm">Confirm new password</Label>
            <PasswordInput id="pw-confirm" autoComplete="new-password" maxLength={128} value={form.confirm} onChange={set("confirm")} {...aria("confirm")} />
            {fieldError("confirm")}
          </div>
          <div>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {busy ? "Changing…" : "Change password"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function AccountPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const onLogout = async () => {
    setBusy(true);
    try {
      await logout();
    } finally {
      navigate("/login", { replace: true });
    }
  };
  return (
    <PageContainer>
      <PageHeader
        title="Account"
        description="Your name, email and password."
        actions={
          <Button variant="secondary" onClick={onLogout} disabled={busy}>
            <LogOut /> Log out
          </Button>
        }
      />
      <div className="flex flex-col gap-6">
        <ProfileCard />
        <PasswordCard />
      </div>
    </PageContainer>
  );
}
