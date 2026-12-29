import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { learningApi } from "@/services/api/learning";
import type { CardRating, Flashcard, HandsOnTask, NoteIn, Practice } from "@/types/learning";

const keys = {
  practice: (topicId: number) => ["learning", "practice", topicId] as const,
  cards: (topicId: number) => ["learning", "cards", topicId] as const,
  recap: (topicId: number) => ["learning", "recap", topicId] as const,
  revision: ["learning", "revision"] as const,
  notes: (collectionId: number) => ["learning", "notes", collectionId] as const,
  tasks: (topicId: number) => ["learning", "tasks", topicId] as const,
  usage: ["learning", "usage"] as const,
};

export const usePractice = (topicId: number) => useQuery({ queryKey: keys.practice(topicId), queryFn: () => learningApi.practice(topicId) });
export const useTopicCards = (topicId: number) => useQuery({ queryKey: keys.cards(topicId), queryFn: () => learningApi.topicCards(topicId) });
export const useRecap = (topicId: number) => useQuery({ queryKey: keys.recap(topicId), queryFn: () => learningApi.recap(topicId) });
export const useRevision = (collectionId?: number) =>
  useQuery({ queryKey: [...keys.revision, collectionId ?? "all"], queryFn: () => learningApi.revision(collectionId) });

export function usePracticeMutations(topicId: number) {
  const qc = useQueryClient();
  const store = (data: Practice) => qc.setQueryData(keys.practice(topicId), data);
  const refresh = () => {
    for (const queryKey of [keys.practice(topicId), keys.cards(topicId), keys.recap(topicId), keys.revision, keys.usage]) void qc.invalidateQueries({ queryKey });
  };
  return {
    make: useMutation({ mutationFn: (data: { part: number; want: "both" | "questions" | "cards" }) => learningApi.makePractice(topicId, data), onSuccess: store, onSettled: refresh }),
    start: useMutation({ mutationFn: () => learningApi.startQuiz(topicId) }),
    answer: useMutation({ mutationFn: ({ id, ...data }: { id: number; round: string; choice?: number; text?: string }) => learningApi.answerQuestion(id, data) }),
    removeQuestion: useMutation({ mutationFn: learningApi.deleteQuestion, onSettled: refresh }),
    review: useMutation({
      mutationFn: (round?: string) => learningApi.reviewTopic(topicId, round),
      onSuccess: store,
      onSettled: () => {
        refresh();
        void qc.invalidateQueries({ queryKey: ["learning", "plan"] });
      },
    }),
  };
}

export function useCardMutations(topicId?: number) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["learning", "cards"] });
    void qc.invalidateQueries({ queryKey: ["learning", "practice"] });
    void qc.invalidateQueries({ queryKey: keys.revision });
  };
  return {
    refresh,
    add: useMutation({
      mutationFn: ({ collectionId, ...data }: { collectionId: number; front: string; back: string }) => learningApi.addCard(collectionId, { ...data, topic_id: topicId }),
      onSettled: refresh,
    }),
    update: useMutation({ mutationFn: ({ id, ...data }: { id: number; front: string; back: string }) => learningApi.updateCard(id, data), onSettled: refresh }),
    remove: useMutation({ mutationFn: learningApi.deleteCard, onSettled: refresh }),
    // The lists are refreshed when the round is over, so cards don't disappear while going through them.
    rate: useMutation({ mutationFn: (v: { card: Flashcard; rating: CardRating }) => learningApi.reviewCard(v.card.id, v.rating) }),
  };
}

export const useNotes = (collectionId: number) => useQuery({ queryKey: keys.notes(collectionId), queryFn: () => learningApi.notes(collectionId) });

export function useNoteMutations(collectionId: number) {
  const qc = useQueryClient();
  const onSettled = () => void qc.invalidateQueries({ queryKey: keys.notes(collectionId) });
  return {
    add: useMutation({ mutationFn: (data: NoteIn) => learningApi.addNote(collectionId, data), onSettled }),
    update: useMutation({ mutationFn: ({ id, ...data }: { id: number; title?: string; body?: string; done?: boolean }) => learningApi.updateNote(id, data), onSettled }),
    remove: useMutation({ mutationFn: learningApi.deleteNote, onSettled }),
  };
}

export const useTasks = (topicId: number) => useQuery({ queryKey: keys.tasks(topicId), queryFn: () => learningApi.tasks(topicId) });

export function useCreateTask(topicId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { size: "exercise" | "project"; wish?: string }) => learningApi.createTask(topicId, data),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.tasks(topicId) });
      void qc.invalidateQueries({ queryKey: keys.usage });
    },
  });
}

export function useTaskMutations(topicId: number, id: number) {
  const qc = useQueryClient();
  const onSuccess = (task: HandsOnTask) =>
    qc.setQueryData<{ items: HandsOnTask[] }>(keys.tasks(topicId), (old) => old && { items: old.items.map((t) => (t.id === task.id ? task : t)) });
  const onSettled = () => void qc.invalidateQueries({ queryKey: keys.usage });
  // A checked task is evidence for the level of the topic.
  const onReviewed = () => [keys.usage, keys.practice(topicId), keys.revision].forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
  return {
    hint: useMutation({ mutationFn: () => learningApi.nextHint(id), onSuccess }),
    solution: useMutation({ mutationFn: () => learningApi.solution(id), onSuccess, onSettled }),
    review: useMutation({ mutationFn: (data: { submission: string; deep: boolean }) => learningApi.reviewWork(id, data), onSuccess, onSettled: onReviewed }),
    update: useMutation({ mutationFn: (data: { done?: boolean; submission?: string }) => learningApi.updateTask(id, data), onSuccess }),
    remove: useMutation({ mutationFn: () => learningApi.deleteTask(id), onSettled: () => void qc.invalidateQueries({ queryKey: keys.tasks(topicId) }) }),
  };
}
