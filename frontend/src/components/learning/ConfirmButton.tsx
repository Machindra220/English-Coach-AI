import { useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Delete button that asks once, in place. */
export function ConfirmButton({ label, question, onConfirm, pending, children }: { label: string; question: string; onConfirm: () => void; pending?: boolean; children?: ReactNode }) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={question}>
        {question}
        <Button size="sm" variant="danger" disabled={pending} autoFocus onClick={onConfirm}>
          Yes, delete
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => setAsking(false)}>
          Keep
        </Button>
      </span>
    );
  }
  return (
    <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-soft" aria-label={label} title={label} onClick={() => setAsking(true)}>
      <Trash2 /> {children}
    </Button>
  );
}
