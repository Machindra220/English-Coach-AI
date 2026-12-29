import { useRef } from "react";
import { patience } from "@/lib/connection";
import { randomId, retryLostConnection } from "@/lib/retry";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { learningApi } from "@/services/api/learning";
import type { AskIn, CollectionIn, LearningCollection, LearningPlan, LearningSession, LessonVariant, Level } from "@/types/learning";

const keys = {
  all: ["learning"] as const,
  collections: ["learning", "collections"] as const,
  collection: (id: number) => ["learning", "collection", id] as const,
  outline: (id: number, version = "") => ["learning", "outline", id, version] as const,
  section: (id: number) => ["learning", "section", id] as const,
  session: (collectionId: number) => ["learning", "session", collectionId] as const,
  plan: (collectionId: number) => ["learning", "plan", collectionId] as const,
  lessons: (topicId: number) => ["learning", "lessons", topicId] as const,
  resources: ["learning", "resources"] as const,
  usage: (filter: object) => ["learning", "usage", filter] as const,
};

/** True while the backend is still reading or indexing something. */
export const isWorking = (c: LearningCollection) =>
  c.sources.some((s) => s.status === "pending" || s.status === "processing" || (s.status === "ready" && s.embedding_status === "pending"));

export const useCollections = () =>
  useQuery({
    queryKey: keys.collections,
    queryFn: learningApi.collections,
    refetchInterval: (q) => (q.state.data?.items.some(isWorking) ? 2500 * patience() : false),
  });

export const useCollection = (id: number) =>
  useQuery({
    queryKey: keys.collection(id),
    queryFn: () => learningApi.collection(id),
    enabled: Number.isFinite(id),
    refetchInterval: (q) => (q.state.data && isWorking(q.state.data) ? 2000 * patience() : false),
  });

export const versionOf = (c: LearningCollection) => c.sources.map((s) => `${s.id}.${s.version}.${s.processed_at ?? ""}`).join();

/** Loaded again whenever a source appears, disappears or finishes processing. */
export function useOutline(collection: LearningCollection) {
  const version = versionOf(collection);
  return useQuery({
    queryKey: keys.outline(collection.id, version),
    queryFn: () => learningApi.outline(collection.id),
    placeholderData: keepPreviousData,
  });
}

export const useSection = (id: number | null, version: string) =>
  useQuery({ queryKey: [...keys.section(id ?? 0), version], queryFn: () => learningApi.section(id!), enabled: id !== null, staleTime: 60_000 });

export const useLearningSession = (collectionId: number) =>
  useQuery({ queryKey: keys.session(collectionId), queryFn: () => learningApi.openSession(collectionId), staleTime: Infinity });

export const useLearningUsage = (filter: { collectionId?: number; sessionId?: number } = {}) =>
  useQuery({ queryKey: keys.usage(filter), queryFn: () => learningApi.usage(filter) });

export function useCollectionMutations(id: number) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.collection(id) });
    void qc.invalidateQueries({ queryKey: keys.collections });
  };
  return {
    refresh,
    update: useMutation({
      mutationFn: (data: Partial<CollectionIn>) => learningApi.updateCollection(id, data),
      onSuccess: (data) => qc.setQueryData(keys.collection(id), data),
      onSettled: () => void qc.invalidateQueries({ queryKey: keys.collections }),
    }),
    remove: useMutation({
      mutationFn: () => learningApi.deleteCollection(id),
      onSuccess: () => {
        qc.removeQueries({ queryKey: keys.session(id) });
        void qc.invalidateQueries({ queryKey: keys.collections });
      },
    }),
    reprocess: useMutation({ mutationFn: learningApi.reprocess, onSettled: refresh }),
    refreshRepo: useMutation({ mutationFn: learningApi.refresh, onSettled: refresh }),
    removeSource: useMutation({ mutationFn: learningApi.deleteSource, onSettled: refresh }),
  };
}

export function useSetPosition() {
  return useMutation({ mutationFn: (v: { sessionId: number; sectionId: number }) => learningApi.setPosition(v.sessionId, v.sectionId) });
}

export function useAsk(collectionId: number, sessionId: number) {
  const qc = useQueryClient();
  // The same question sent again after a failure keeps its id, so an answer that was lost on the way isn't paid for twice.
  const last = useRef<{ content: string; id: string } | null>(null);
  return useMutation({
    mutationFn: (data: AskIn) => {
      const content = JSON.stringify(data);
      if (last.current?.content !== content) last.current = { content, id: randomId() };
      return learningApi.ask(sessionId, { ...data, request_id: last.current.id });
    },
    ...retryLostConnection,
    onSuccess: ({ question, answer }) => {
      last.current = null;
      qc.setQueryData<LearningSession>(keys.session(collectionId), (old) => (old && old.id === sessionId ? { ...old, messages: [...old.messages, question, answer] } : old));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["learning", "usage"] });
      void qc.invalidateQueries({ queryKey: keys.collection(collectionId) });
    },
  });
}

export function useNewConversation(collectionId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => learningApi.openSession(collectionId, true),
    onSuccess: (data) => qc.setQueryData(keys.session(collectionId), data),
  });
}

// ---- guided learning -------------------------------------------------------
export const usePlan = (c: LearningCollection) =>
  useQuery({ queryKey: [...keys.plan(c.id), versionOf(c)], queryFn: () => learningApi.plan(c.id), placeholderData: keepPreviousData });

export function usePlanMutations(collectionId: number) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.plan(collectionId) });
    void qc.invalidateQueries({ queryKey: keys.collections });
  };
  const store = (plan: LearningPlan) => qc.setQueriesData<LearningPlan>({ queryKey: keys.plan(collectionId) }, plan);
  return {
    create: useMutation({
      mutationFn: (data: { method: "ai" | "outline" | "goal"; level: Level; goal?: string }) => learningApi.createPlan(collectionId, data),
      onSuccess: store,
      onSettled: () => {
        refresh();
        void qc.invalidateQueries({ queryKey: keys.resources });
        void qc.invalidateQueries({ queryKey: ["learning", "usage"] });
      },
    }),
    level: useMutation({
      mutationFn: (level: Level) => learningApi.setLevel(collectionId, level),
      onSuccess: store,
      onSettled: () => void qc.invalidateQueries({ queryKey: ["learning", "lessons"] }),
    }),
    order: useMutation({ mutationFn: (ids: number[]) => learningApi.orderTopics(collectionId, ids), onSuccess: store, onSettled: refresh }),
    // Waits for the new plan, so the topic can be opened right away.
    pick: useMutation({
      mutationFn: (sectionId: number) => learningApi.pickTopic(collectionId, sectionId),
      onSuccess: () => qc.invalidateQueries({ queryKey: keys.plan(collectionId) }),
    }),
    update: useMutation({
      mutationFn: ({ id, ...data }: { id: number } & Parameters<typeof learningApi.updateTopic>[1]) => learningApi.updateTopic(id, data),
      onSuccess: (topic) =>
        qc.setQueriesData<LearningPlan>({ queryKey: keys.plan(collectionId) }, (old) => {
          if (!old) return old;
          const topics = old.topics.map((t) => (t.id === topic.id ? topic : t));
          return { ...old, topics, completed: topics.filter((t) => t.status === "completed").length };
        }),
      onSettled: refresh,
    }),
    remove: useMutation({ mutationFn: learningApi.deleteTopic, onSettled: refresh }),
  };
}

export const useLessons = (topicId: number, part: number, version: string) =>
  useQuery({ queryKey: [...keys.lessons(topicId), part, version], queryFn: () => learningApi.lessons(topicId, part) });

export function useCreateLesson(collectionId: number, topicId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { part: number; variant: LessonVariant; renew?: boolean }) => learningApi.createLesson(topicId, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.lessons(topicId) }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.plan(collectionId) });
      void qc.invalidateQueries({ queryKey: ["learning", "usage"] });
    },
  });
}

export const useTopicResources = (topicId: number) =>
  useQuery({ queryKey: [...keys.resources, "topic", topicId], queryFn: () => learningApi.resources(topicId) });

export const useSavedResources = (collectionId: number) =>
  useQuery({ queryKey: [...keys.resources, "saved", collectionId], queryFn: () => learningApi.savedResources(collectionId) });

export function useFindResources(topicId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (wish: string) => learningApi.findResources(topicId, wish),
    onSuccess: (data) => qc.setQueryData([...keys.resources, "topic", topicId], data),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["learning", "usage"] }),
  });
}

export function useSaveResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; saved: boolean }) => learningApi.saveResource(v.id, v.saved),
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.resources }),
  });
}
