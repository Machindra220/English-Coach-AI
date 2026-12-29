import { patience } from "@/lib/connection";
import { retryLostConnection } from "@/lib/retry";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api/endpoints";
import type { PracticeStatus, PresentationMode, PresentationSessionIn, UserSettings, VocabularyStatus, Writing, WritingKind } from "@/types/api";

export const queryKeys = {
  catalog: ["catalog"] as const,
  settings: ["settings"] as const,
  providers: ["providers"] as const,
  sessions: (limit: number, offset: number, topic?: string) => ["sessions", limit, offset, topic ?? ""] as const,
  session: (id: number) => ["session", id] as const,
  stats: ["stats"] as const,
  report: (sessionId: number) => ["report", sessionId] as const,
  practice: (status: string, opts: object = {}) => ["practice", status, opts] as const,
  vocabulary: (status: string, q?: string) => ["vocabulary", status, q ?? ""] as const,
  analytics: ["analytics"] as const,
  comparison: ["comparison"] as const,
  writingList: (limit: number) => ["writing", "list", limit] as const,
  writing: (id: number) => ["writing", id] as const,
  presentationList: (limit: number) => ["presentation", "list", limit] as const,
  presentation: (id: number) => ["presentation", id] as const,
};

export const useAppUsage = () => useQuery({ queryKey: ["app-usage"], queryFn: () => api.usage() });
export const useCatalog = () => useQuery({ queryKey: queryKeys.catalog, queryFn: api.catalog, staleTime: Infinity });
export const useSettings = () => useQuery({ queryKey: queryKeys.settings, queryFn: api.getSettings });
export const useProviders = () => useQuery({ queryKey: queryKeys.providers, queryFn: api.providers });
export const useStats = () => useQuery({ queryKey: queryKeys.stats, queryFn: api.stats });
export const useSessions = (limit = 20, offset = 0, topic?: string) =>
  useQuery({ queryKey: queryKeys.sessions(limit, offset, topic), queryFn: () => api.sessions(limit, offset, topic) });
export const useSessionDetail = (id: number) =>
  useQuery({ queryKey: queryKeys.session(id), queryFn: () => api.session(id), enabled: Number.isFinite(id) });

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<UserSettings>) => api.updateSettings(data),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.settings, data);
      void qc.invalidateQueries({ queryKey: queryKeys.providers });
      void qc.invalidateQueries({ queryKey: queryKeys.comparison });
    },
  });
}

export function useProviderKeyMutations(provider: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.providers });
    void qc.invalidateQueries({ queryKey: queryKeys.comparison });
  };
  return {
    save: useMutation({ mutationFn: (key: string) => api.saveKey(provider, key), onSettled: refresh }),
    test: useMutation({ mutationFn: () => api.testKey(provider), onSettled: refresh }),
    remove: useMutation({ mutationFn: () => api.deleteKey(provider), onSettled: refresh }),
  };
}

/** The session's coaching report. Polls every 3 s while the analysis is queued or running. */
export const useReport = (sessionId: number, enabled = true) =>
  useQuery({
    queryKey: queryKeys.report(sessionId),
    queryFn: () => api.report(sessionId),
    enabled: enabled && Number.isFinite(sessionId),
    refetchInterval: (q) => (q.state.data && ["pending", "running"].includes(q.state.data.status) ? 3000 * patience() : false),
  });

export function useRequestReport(sessionId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (force: boolean) => api.requestReport(sessionId, force),
    onSuccess: (data) => qc.setQueryData(queryKeys.report(sessionId), data),
  });
}

export interface PracticeFilters {
  sessionId?: number;
  category?: string;
  q?: string;
  limit?: number;
}

export const usePracticeItems = (status: PracticeStatus | "all", filters: PracticeFilters = {}) =>
  useQuery({
    queryKey: queryKeys.practice(status, filters),
    queryFn: () => api.practiceItems(status, filters),
    placeholderData: keepPreviousData,
  });

export const useVocabulary = (status: VocabularyStatus | "all", q?: string) =>
  useQuery({ queryKey: queryKeys.vocabulary(status, q), queryFn: () => api.vocabulary(status, q), placeholderData: keepPreviousData });

export function useSetVocabularyStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: VocabularyStatus }) => api.setVocabularyStatus(id, status),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["vocabulary"] });
      void qc.invalidateQueries({ queryKey: ["report"] });
      void qc.invalidateQueries({ queryKey: queryKeys.analytics });
    },
  });
}

export const useAnalytics = () => useQuery({ queryKey: queryKeys.analytics, queryFn: () => api.analytics(12) });

export function useSetPracticeStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: PracticeStatus }) => api.setPracticeStatus(id, status),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["practice"] });
      void qc.invalidateQueries({ queryKey: ["report"] });
      void qc.invalidateQueries({ queryKey: queryKeys.stats });
      void qc.invalidateQueries({ queryKey: queryKeys.analytics });
    },
  });
}

export const useComparison = () => useQuery({ queryKey: queryKeys.comparison, queryFn: api.providerComparison });

export const useWritingList = (limit = 20) =>
  useQuery({ queryKey: queryKeys.writingList(limit), queryFn: () => api.writingList(limit, 0), placeholderData: keepPreviousData });

export const useWriting = (id: number | null) =>
  useQuery({ queryKey: queryKeys.writing(id ?? -1), queryFn: () => api.writing(id!), enabled: id !== null });

export function useSubmitWriting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { kind: WritingKind; context?: string; text: string }) => api.submitWriting(data),
    ...retryLostConnection,
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.writing(data.id), data);
      void qc.invalidateQueries({ queryKey: ["writing", "list"] });
      void qc.invalidateQueries({ queryKey: queryKeys.comparison });
    },
  });
}

export function useDeleteWriting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteWriting(id),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: queryKeys.writing(id) });
      void qc.invalidateQueries({ queryKey: ["writing", "list"] });
    },
  });
}

export function useCheckExercise(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ index, answer }: { index: number; answer: string }) => api.checkExercise(id, index, answer),
    onSuccess: (result) => {
      qc.setQueryData<Writing>(queryKeys.writing(id), (old) =>
        old ? { ...old, exercises: old.exercises.map((e) => (e.index === result.exercise.index ? result.exercise : e)) } : old,
      );
    },
  });
}

export const usePresentationSessions = (limit = 10) =>
  useQuery({ queryKey: queryKeys.presentationList(limit), queryFn: () => api.presentationSessions(limit) });

const PLAN_BUSY = ["waiting", "pending", "running"];

/** Polls every 3 s while the improvement plan or communication report is still being written. */
export const usePresentationSession = (id: number | null) =>
  useQuery({
    queryKey: queryKeys.presentation(id ?? -1),
    queryFn: () => api.presentationSession(id as number),
    enabled: id != null,
    refetchInterval: (q) => {
      const d = q.state.data;
      if (!d) return false;
      return PLAN_BUSY.includes(d.plan_status) || ["pending", "running"].includes(d.report_status ?? "") ? 3000 * patience() : false;
    },
  });

export const usePresentationProgress = (mode?: PresentationMode, days?: number) =>
  useQuery({ queryKey: ["presentation", "progress", mode ?? "", days ?? 0], queryFn: () => api.presentationProgress(mode, days) });

export function useRetryPresentationPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.retryPresentationPlan(id),
    onSuccess: (saved) => qc.setQueryData(queryKeys.presentation(saved.id), saved),
  });
}

export function useSavePresentationSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: PresentationSessionIn) => api.savePresentationSession(data),
    onSuccess: (saved) => {
      qc.setQueryData(queryKeys.presentation(saved.id), saved);
      void qc.invalidateQueries({ queryKey: ["presentation", "list"] });
      void qc.invalidateQueries({ queryKey: ["presentation", "progress"] });
    },
  });
}

export function useDeletePresentationSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deletePresentationSession(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["presentation", "list"] });
      void qc.invalidateQueries({ queryKey: ["presentation", "progress"] });
    },
  });
}
