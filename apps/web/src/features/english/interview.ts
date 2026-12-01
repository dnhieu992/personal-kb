'use client';

import type {
  InterviewChatInput,
  InterviewChatResult,
  InterviewReview,
  InterviewTopicDetail,
  InterviewTopicSummary,
  UpdateInterviewTopicInput,
} from '@pkb/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '@/shared/http';

/** Interview Check client (isolated English module: /api/english/interview/*). */
export const interviewApi = {
  list: () => http.get<InterviewTopicSummary[]>('/english/interview/topics'),
  get: (id: string) => http.get<InterviewTopicDetail>(`/english/interview/topics/${id}`),
  create: (content = '') => http.post<InterviewTopicDetail>('/english/interview/topics', { content }),
  update: (id: string, input: UpdateInterviewTopicInput) => http.patch<InterviewTopicDetail>(`/english/interview/topics/${id}`, input),
  remove: (id: string) => http.del<{ deleted: boolean }>(`/english/interview/topics/${id}`),
  evaluate: (id: string, content: string) => http.post<InterviewReview>(`/english/interview/topics/${id}/evaluate`, { content }),
  review: (id: string) => http.get<InterviewReview>(`/english/interview/reviews/${id}`),
  chat: (reviewId: string, input: InterviewChatInput) =>
    http.post<InterviewChatResult>(`/english/interview/reviews/${reviewId}/chat`, input),
};

export const interviewKeys = {
  all: ['english', 'interview'] as const,
  list: () => ['english', 'interview', 'list'] as const,
  one: (id: string) => ['english', 'interview', 'topic', id] as const,
};

export const useInterviewTopics = () => useQuery({ queryKey: interviewKeys.list(), queryFn: interviewApi.list });

/** The topic; polled every 3 s while its latest review is still running. */
export const useInterviewTopic = (id: string) =>
  useQuery({
    queryKey: interviewKeys.one(id),
    queryFn: () => interviewApi.get(id),
    refetchInterval: (q) => (q.state.data?.reviews.at(-1)?.status === 'PENDING' ? 3000 : false),
  });

export function useCreateInterviewTopic() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => interviewApi.create(),
    onSuccess: () => qc.invalidateQueries({ queryKey: interviewKeys.list() }),
  });
}

export function useDeleteInterviewTopic() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => interviewApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: interviewKeys.all }),
  });
}

/** Autosave / rename: the server copy wins back into the cache, but the editor keeps its own text. */
export function useUpdateInterviewTopic(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateInterviewTopicInput) => interviewApi.update(id, input),
    onSuccess: (t) => {
      qc.setQueryData(interviewKeys.one(id), t);
      qc.invalidateQueries({ queryKey: interviewKeys.list() });
    },
  });
}

export function useEvaluateInterview(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => interviewApi.evaluate(id, content),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: interviewKeys.one(id) });
      qc.invalidateQueries({ queryKey: interviewKeys.list() });
    },
  });
}

/** Score colour at the Senior bar. */
export function scoreTone(score: number | null | undefined): string {
  if (score == null) return 'tone-gray';
  if (score >= 85) return 'tone-green';
  if (score >= 70) return 'tone-sky';
  if (score >= 50) return 'tone-amber';
  return 'tone-red';
}
