import type { CreditSummary, CreditTopup, CreditTopupInput } from '@pkb/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '@/shared/http';

export const creditApi = {
  summary: () => http.get<CreditSummary>('/ai/credit'),
  addTopup: (input: CreditTopupInput) => http.post<CreditTopup>('/ai/credit/topups', input),
  removeTopup: (id: string) => http.del(`/ai/credit/topups/${id}`),
};

export const creditKeys = { all: ['ai-credit'] as const };

export const useCreditSummary = () => useQuery({ queryKey: creditKeys.all, queryFn: creditApi.summary, refetchInterval: 30_000 });

export function useCreditMutation<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: creditKeys.all }) });
}

/** $0.0123 for small amounts, $12.34 otherwise. */
export function formatCost(v: number | null | undefined): string {
  if (v == null) return '—';
  return `$${v.toFixed(Math.abs(v) < 1 ? 4 : 2)}`;
}
