import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { retryLostConnection } from "@/lib/retry";
import { voiceApi } from "@/services/api/voice";
import type { VoiceMode } from "@/types/voice";

const keys = {
  overview: ["learning", "voice"] as const,
  status: ["learning", "voice-status"] as const,
  session: (topicId: number, mode: VoiceMode) => ["learning", "voice-session", topicId, mode] as const,
  history: (topicId: number) => ["learning", "teachbacks", topicId] as const,
};

export const useVoiceOverview = () => useQuery({ queryKey: keys.overview, queryFn: voiceApi.overview });
export const useVoiceStatus = () => useQuery({ queryKey: keys.status, queryFn: voiceApi.status });
export const useTeachbacks = (topicId: number) => useQuery({ queryKey: keys.history(topicId), queryFn: () => voiceApi.history(topicId) });

/** Opens the unfinished session of this topic, or a new one. Asked again on every visit, never in between. */
export const useVoiceSessionOf = (topicId: number, mode: VoiceMode) =>
  useQuery({ queryKey: keys.session(topicId, mode), queryFn: () => voiceApi.start(topicId, mode), staleTime: Infinity, gcTime: 0 });

export function useNewVoiceSession(topicId: number, mode: VoiceMode) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => voiceApi.start(topicId, mode, true),
    onSuccess: (session) => {
      qc.setQueryData(keys.session(topicId, mode), session);
      void qc.invalidateQueries({ queryKey: keys.overview });
    },
  });
}

export function useVoiceConsent() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: voiceApi.consent, onSuccess: (data) => qc.setQueryData(keys.status, data) });
}

export function useRemoveVoiceSession() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: voiceApi.remove, onSettled: () => qc.invalidateQueries({ queryKey: keys.overview }) });
}

export function useCheckExplanation(topicId: number, sessionId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (transcript: string) => voiceApi.check(sessionId, transcript),
    ...retryLostConnection, // the same text is never evaluated twice
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.history(topicId) });
      for (const name of ["voice", "activity", "revision", "practice"]) void qc.invalidateQueries({ queryKey: ["learning", name] });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["learning", "usage"] }),
  });
}

export function useTeachbackMutations(topicId: number) {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: keys.history(topicId) });
  return {
    answer: useMutation({ mutationFn: voiceApi.modelAnswer, onSuccess: refresh }),
    journal: useMutation({ mutationFn: voiceApi.toJournal, onSuccess: refresh }),
    forget: useMutation({ mutationFn: voiceApi.forgetTranscript, onSuccess: refresh }),
  };
}
