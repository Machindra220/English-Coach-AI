import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Check, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/theme/ThemeToggle";
import { passwordHints } from "@/auth/passwordHints";
import { cn } from "@/lib/utils";
import { AuthHero, AuthHeroCompact } from "./AuthHero";

/**
 * Split-screen layout for the sign-in pages: a motivational photo on the left (a compact banner
 * on small screens) and the form on the right.
 */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-full bg-background">
      <AuthHero />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="absolute right-3 top-3 z-10 lg:static lg:flex lg:justify-end lg:p-3">
          <div className="rounded-md bg-surface/90 lg:bg-transparent">
            <ThemeToggle />
          </div>
        </div>
        <AuthHeroCompact />
        <main className="flex flex-1 items-start justify-center px-4 py-8 sm:px-8 lg:items-center lg:py-12">
          <div className="w-full max-w-sm">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
            <div className="mt-6">{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}

/** Live checklist under a new-password field. */
export function PasswordHintList({ password, email }: { password: string; email: string }) {
  return (
    <ul className="mt-1 flex flex-col gap-0.5 text-xs" aria-label="Password tips">
      {passwordHints(password, email).map((h) => (
        <li key={h.text} className={cn("flex items-center gap-1.5", h.ok ? "text-success" : "text-muted-foreground")}>
          <Check className={cn("size-3", !h.ok && "opacity-30")} aria-hidden />
          {h.text}
        </li>
      ))}
      <li className="text-muted-foreground">Tip: a short sentence you'll remember is strong and easy to type.</li>
    </ul>
  );
}

/** Password field with a show/hide button. */
export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function PasswordInput(
  { className, ...props },
  ref,
) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={visible ? "text" : "password"} className={cn("pr-10", className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
});
