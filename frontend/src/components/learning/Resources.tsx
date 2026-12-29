import { useState, type FormEvent } from "react";
import { Bookmark, BookmarkCheck, ExternalLink, Globe, Loader2 } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFindResources, useSaveResource, useTopicResources } from "@/hooks/learningQueries";
import type { LearningResource } from "@/types/learning";

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export function ResourceList({ items, showTopic }: { items: LearningResource[]; showTopic?: boolean }) {
  const save = useSaveResource();
  return (
    <ul className="flex flex-col gap-2">
      {items.map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-surface p-3 text-sm">
          <div className="flex min-w-0 flex-col gap-1">
            <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="break-words font-medium text-primary underline-offset-2 hover:underline">
              {r.title} <ExternalLink className="inline size-3.5" aria-label="(opens in a new tab)" />
            </a>
            <div className="break-words text-xs text-muted-foreground">
              {hostOf(r.url)}
              {showTopic && ` · for ${r.topic_title}`}
            </div>
            <p className="break-words text-muted-foreground">{r.why}</p>
            <div className="flex flex-wrap gap-1.5">
              {r.official && <Badge variant="success">Official</Badge>}
              <Badge className="capitalize">{r.kind}</Badge>
              <Badge className="capitalize">{r.level}</Badge>
              {r.paid && <Badge variant="warning">Paid</Badge>}
              {!r.link_ok && (
                <Badge variant="warning" title="The site didn't answer our check. The page may still work in your browser.">
                  Link not checked
                </Badge>
              )}
            </div>
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-pressed={r.saved}
            aria-label={r.saved ? `Remove ${r.title} from saved` : `Save ${r.title}`}
            disabled={save.isPending && save.variables.id === r.id}
            onClick={() => save.mutate({ id: r.id, saved: !r.saved })}
          >
            {r.saved ? <BookmarkCheck className="text-primary" /> : <Bookmark />}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Web pages for one topic. Searches only when asked. */
export function TopicResources({ topicId, consent }: { topicId: number; consent: boolean }) {
  const [wish, setWish] = useState("");
  const { data } = useTopicResources(topicId);
  const find = useFindResources(topicId);
  if (!data) return null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    find.mutate(wish.trim());
  };
  return (
    <section aria-labelledby="web-resources" className="flex flex-col gap-3 border-t border-border pt-5">
      <h3 id="web-resources" className="flex items-center gap-2 text-sm font-semibold">
        <Globe className="size-4 text-primary" /> Learn more on the web
      </h3>
      {data.items.length > 0 && <ResourceList items={data.items} />}
      {find.isSuccess && data.items.length === 0 && <p className="text-sm text-muted-foreground">The search found no suitable page. Try a different wish.</p>}
      {find.isError && <Alert tone="error">{find.error.message}</Alert>}
      {!data.available ? (
        <p className="text-sm text-muted-foreground">{data.message}</p>
      ) : (
        consent && (
          <form onSubmit={submit} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-2">
              <Input aria-label="What kind of page (optional)" value={wish} maxLength={200} onChange={(e) => setWish(e.target.value)} placeholder="Optional: videos, a hands-on tutorial…" className="min-w-48 flex-1" />
              <Button type="submit" variant="secondary" disabled={find.isPending}>
                {find.isPending && <Loader2 className="animate-spin" />} {find.isPending ? "Searching…" : data.items.length ? "Search again" : "Find resources"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              One web search costs about 1 to 4 cents on your key. Only the topic's name and goal are sent. Results you don't save are replaced by the next search.
            </p>
          </form>
        )
      )}
    </section>
  );
}
