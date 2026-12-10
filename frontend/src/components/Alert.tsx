import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

const styles = {
  info: { box: "border-primary/20 bg-primary-soft text-foreground", icon: Info, iconCls: "text-primary" },
  success: { box: "border-success/20 bg-success-soft text-foreground", icon: CheckCircle2, iconCls: "text-success" },
  warning: { box: "border-warning/20 bg-warning-soft text-foreground", icon: AlertCircle, iconCls: "text-warning" },
  error: { box: "border-danger/20 bg-danger-soft text-foreground", icon: AlertCircle, iconCls: "text-danger" },
};

export function Alert({
  tone = "info",
  title,
  children,
  onDismiss,
  className,
}: {
  tone?: keyof typeof styles;
  title?: string;
  children?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  const s = styles[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-3 rounded-lg border p-3 text-sm", s.box, className)}>
      <s.icon className={cn("mt-0.5 size-4 shrink-0", s.iconCls)} />
      <div className="min-w-0 flex-1">
        {title && <div className="font-medium">{title}</div>}
        {children && <div className={cn(title && "mt-0.5", "text-foreground/80")}>{children}</div>}
      </div>
      {onDismiss && (
        <button onClick={onDismiss} className="-m-1 rounded p-1 text-muted-foreground hover:bg-foreground/5" aria-label="Dismiss">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
