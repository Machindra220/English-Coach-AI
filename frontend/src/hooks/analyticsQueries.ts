import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { analyticsApi } from "@/services/api/analytics";
import type { AnalyticsFilter, GoalIn, LearningGoal } from "@/types/analytics";

const keys = {
  analytics: (filter: AnalyticsFilter) => ["learning", "analytics", filter] as const,
  summary: ["learning", "progress-summary"] as const,
  goals: ["learning", "goals"] as const,
};
// Counted by the server from saved results and free, so a page that is opened again shows what was learned since.
const fresh = { staleTime: 0, refetchOnMount: "always" } as const;

export const useLearningAnalytics = (filter: AnalyticsFilter) =>
  useQuery({ queryKey: keys.analytics(filter), queryFn: () => analyticsApi.get(filter), placeholderData: keepPreviousData, ...fresh });
/** Under "usage", so that every new AI call refreshes it. */
export const useUsageReport = (filter: AnalyticsFilter) =>
  useQuery({ queryKey: ["learning", "usage", "report", filter], queryFn: () => analyticsApi.usage(filter), placeholderData: keepPreviousData, ...fresh });
export const useProgressSummary = () => useQuery({ queryKey: keys.summary, queryFn: analyticsApi.summary, ...fresh });
export const useGoals = () => useQuery({ queryKey: keys.goals, queryFn: analyticsApi.goals, ...fresh });

export function useSummaryMutations() {
  const qc = useQueryClient();
  const reload = () => void qc.invalidateQueries({ queryKey: keys.summary });
  return {
    write: useMutation({
      mutationFn: analyticsApi.writeSummary,
      onSuccess: (data) => qc.setQueryData(keys.summary, data),
      onError: reload, // the summary may be saved although the reply got lost
      onSettled: () => void qc.invalidateQueries({ queryKey: ["learning", "usage"] }),
    }),
    remove: useMutation({ mutationFn: analyticsApi.removeSummary, onSettled: reload }),
  };
}

export function useGoalMutations() {
  const qc = useQueryClient();
  const onSettled = () => qc.invalidateQueries({ queryKey: keys.goals });
  return {
    save: useMutation({ mutationFn: ({ id, data }: { id?: number; data: GoalIn }) => (id === undefined ? analyticsApi.createGoal(data) : analyticsApi.updateGoal(id, data)), onSettled }),
    status: useMutation({ mutationFn: ({ id, status }: { id: number; status: LearningGoal["status"] }) => analyticsApi.setGoalStatus(id, status), onSettled }),
    remove: useMutation({ mutationFn: analyticsApi.removeGoal, onSettled }),
  };
}
