import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { LearningSource } from "@/types/learning";

export function SourceBadge({ source: s, consent, keywordOnly }: { source: LearningSource; consent: boolean; keywordOnly: boolean }) {
  if (s.status === "pending") return <Badge>Waiting</Badge>;
  if (s.status === "processing")
    return (
      <Badge variant="primary">
        <Loader2 className="size-3 animate-spin" /> Reading {s.progress}%
      </Badge>
    );
  if (s.status === "no_text") return <Badge variant="warning">No readable text</Badge>;
  if (s.status === "failed") return <Badge variant="danger">Failed</Badge>;
  if (s.embedding_status === "pending")
    return (
      <Badge variant="primary">
        <Loader2 className="size-3 animate-spin" /> Indexing
      </Badge>
    );
  if (s.embedding_status === "failed") return <Badge variant="warning">Ready, keyword search</Badge>;
  if (s.embedding_status === "none" && !keywordOnly && !consent) return <Badge variant="success">Ready to read</Badge>;
  return <Badge variant="success">Ready</Badge>;
}
