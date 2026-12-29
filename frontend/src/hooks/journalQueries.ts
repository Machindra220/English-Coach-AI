import { useCallback } from "react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { retryLostConnection } from "@/lib/retry";
import { journalApi } from "@/services/api/journal";
import type { EntryChange, JournalFilter, ReflectionIn } from "@/types/journal";

const keys = {
  all: ["learning", "journal"] as const,
  entries: (filter: JournalFilter) => ["learning", "journal", "entries", filter] as const,
  latest: ["learning", "journal", "latest"] as const,
  summary: ["learning", "journal", "summary"] as const,
  reflection: ["learning", "journal", "reflection"] as const,
  activity: ["learning", "activity"] as const,
};
const PAGE = 20;

export const useJournal = (filter: JournalFilter) =>
  useInfiniteQuery({
    queryKey: keys.entries(filter),
    queryFn: ({ pageParam }) => journalApi.entries(filter, pageParam, PAGE),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return last.items.length && loaded < last.total ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });

export const useLatestEntries = () => useQuery({ queryKey: keys.latest, queryFn: () => journalApi.entries({ drafts: false }, 0, 3) });
export const useJournalSummary = () => useQuery({ queryKey: keys.summary, queryFn: journalApi.summary });
export const useReflection = () => useQuery({ queryKey: keys.reflection, queryFn: journalApi.reflection });
export const useLearningActivity = () => useQuery({ queryKey: keys.activity, queryFn: journalApi.activity });

export function useRefreshJournal() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: keys.all }), [qc]);
}

export function useJournalMutations() {
  const qc = useQueryClient();
  const refresh = useRefreshJournal();
  return {
    update: useMutation({ mutationFn: ({ id, ...data }: { id: number } & EntryChange) => journalApi.update(id, data), onSettled: refresh }),
    remove: useMutation({ mutationFn: journalApi.remove, onSettled: refresh }),
    // The backend answers a repeated request from the saved entry, so sending it again after a lost connection isn't paid for twice.
    reflect: useMutation({
      mutationFn: (data: ReflectionIn) => journalApi.reflect(data),
      ...retryLostConnection,
      onSettled: () => {
        void refresh();
        void qc.invalidateQueries({ queryKey: keys.activity });
        void qc.invalidateQueries({ queryKey: ["learning", "usage"] });
      },
    }),
  };
}
