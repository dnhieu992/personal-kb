import type {
  ApiModel,
  DtPlanner,
  DtBacktest,
  DtJournal,
  DtMemory,
  DtOverview,
  DtParamsVersion,
  DtPlan,
  DtProposal,
  DtRun,
  DtWatchlistItem,
} from '@pkb/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '@/shared/http';

export const dtApi = {
  overview: () => http.get<DtOverview>('/daytrading/overview'),
  addSymbol: (symbol: string) => http.post<DtWatchlistItem>('/daytrading/watchlist', { symbol }),
  toggleSymbol: (v: { symbol: string; enabled: boolean }) => http.patch<DtWatchlistItem>(`/daytrading/watchlist/${v.symbol}`, { enabled: v.enabled }),
  removeSymbol: (symbol: string) => http.del(`/daytrading/watchlist/${symbol}`),
  run: () => http.post<DtRun>('/daytrading/runs'),
  runs: () => http.get<DtRun[]>('/daytrading/runs', { limit: 30 }),
  runPlans: (id: string) => http.get<DtPlan[]>(`/daytrading/runs/${id}/plans`),
  journal: () => http.get<DtJournal>('/daytrading/journal'),
  backtests: () => http.get<DtBacktest[]>('/daytrading/backtests'),
  backtest: (days: number) => http.post<DtBacktest>('/daytrading/backtests', { days }),
  lessons: () => http.post('/daytrading/lessons'),
  proposals: () => http.get<DtProposal[]>('/daytrading/proposals'),
  approve: (id: string) => http.post<DtProposal>(`/daytrading/proposals/${id}/approve`),
  reject: (id: string) => http.post<DtProposal>(`/daytrading/proposals/${id}/reject`),
  params: () => http.get<DtParamsVersion[]>('/daytrading/params'),
  restore: (version: number) => http.post<DtParamsVersion>(`/daytrading/params/${version}/restore`),
  memory: () => http.get<DtMemory>('/daytrading/memory'),
  saveMemory: (body: string) => http.put<DtMemory>('/daytrading/memory', { body }),
  setModel: (model: ApiModel) => http.put('/daytrading/settings', { model }),
  setPlanner: (planner: DtPlanner) => http.put('/daytrading/settings', { planner }),
};

export const dtKeys = {
  all: ['daytrading'] as const,
  overview: () => ['daytrading', 'overview'] as const,
  runs: () => ['daytrading', 'runs'] as const,
  runPlans: (id: string) => ['daytrading', 'runs', id] as const,
  journal: () => ['daytrading', 'journal'] as const,
  backtests: () => ['daytrading', 'backtests'] as const,
  proposals: () => ['daytrading', 'proposals'] as const,
  params: () => ['daytrading', 'params'] as const,
  memory: () => ['daytrading', 'memory'] as const,
};

/** Polls fast while a job is running, slowly otherwise. */
export const useDtOverview = () =>
  useQuery({
    queryKey: dtKeys.overview(),
    queryFn: dtApi.overview,
    refetchInterval: (q) => {
      const b = q.state.data?.busy;
      return b && (b.analyze || b.backtest || b.review) ? 3_000 : 60_000;
    },
  });

export const useDtRuns = () => useQuery({ queryKey: dtKeys.runs(), queryFn: dtApi.runs });
export const useDtRunPlans = (id: string | null) => useQuery({ queryKey: dtKeys.runPlans(id ?? ''), queryFn: () => dtApi.runPlans(id!), enabled: !!id });
export const useDtJournal = () => useQuery({ queryKey: dtKeys.journal(), queryFn: dtApi.journal });
export const useDtBacktests = (poll: boolean) => useQuery({ queryKey: dtKeys.backtests(), queryFn: dtApi.backtests, refetchInterval: poll ? 3_000 : false });
export const useDtProposals = () => useQuery({ queryKey: dtKeys.proposals(), queryFn: dtApi.proposals });
export const useDtParams = () => useQuery({ queryKey: dtKeys.params(), queryFn: dtApi.params });
export const useDtMemory = () => useQuery({ queryKey: dtKeys.memory(), queryFn: dtApi.memory });

/** Any write refetches every day-trading query (and the AI credit page, which a review spends). */
export function useDtMutation<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: dtKeys.all });
      void qc.invalidateQueries({ queryKey: ['ai-credit'] });
    },
  });
}

export function formatPx(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const max = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 10;
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: max }).format(v);
}

export const formatR = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}R`);
export const pct = (v: number) => `${(v * 100).toFixed(0)}%`;
