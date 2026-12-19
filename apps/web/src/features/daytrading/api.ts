import type {
  AgentScope,
  AgentToken,
  AgentTokenCreated,
  DtOrder,
  DtOverview,
  DtPlan,
  DtProposal,
  DtRequest,
  DtWatchlistItem,
  Page,
} from "@pkb/contracts";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { http } from "@/shared/http";

export const PAGE_SIZE = 20;
export type OrderFilter = "all" | "open" | "closed";

export const dtApi = {
  overview: () => http.get<DtOverview>("/daytrading/overview"),
  addSymbol: (symbol: string) =>
    http.post<DtWatchlistItem>("/daytrading/watchlist", { symbol }),
  toggleSymbol: (v: { symbol: string; enabled: boolean }) =>
    http.patch<DtWatchlistItem>(`/daytrading/watchlist/${v.symbol}`, {
      enabled: v.enabled,
    }),
  removeSymbol: (symbol: string) => http.del(`/daytrading/watchlist/${symbol}`),
  signals: (cursor?: string) =>
    http.get<Page<DtPlan>>("/daytrading/signals", {
      limit: PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
    }),
  orders: (status: OrderFilter, cursor?: string) =>
    http.get<Page<DtOrder>>("/daytrading/orders", {
      status,
      limit: PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
    }),
  request: (note: string) =>
    http.post<DtRequest>("/daytrading/requests", { note }),
  proposals: () => http.get<DtProposal[]>("/daytrading/proposals"),
  approve: (id: string) =>
    http.post<DtProposal>(`/daytrading/proposals/${id}/approve`),
  reject: (id: string) =>
    http.post<DtProposal>(`/daytrading/proposals/${id}/reject`),
  tokens: () => http.get<AgentToken[]>("/agent-tokens"),
  createToken: (v: { name: string; scopes: AgentScope[] }) =>
    http.post<AgentTokenCreated>("/agent-tokens", v),
  revokeToken: (id: string) =>
    http.post<AgentToken>(`/agent-tokens/${id}/revoke`),
};

export const dtKeys = {
  all: ["daytrading"] as const,
  overview: () => ["daytrading", "overview"] as const,
  proposals: () => ["daytrading", "proposals"] as const,
  signals: (cursor?: string) =>
    ["daytrading", "signals", cursor ?? ""] as const,
  orders: (status: OrderFilter, cursor?: string) =>
    ["daytrading", "orders", status, cursor ?? ""] as const,
  tokens: () => ["daytrading", "agent-tokens"] as const,
};

/** Polls every 10 s while an "analyse now" request is waiting for the agent, every minute otherwise. */
export const useDtOverview = () =>
  useQuery({
    queryKey: dtKeys.overview(),
    queryFn: dtApi.overview,
    refetchInterval: (q) => {
      const s = q.state.data?.lastRequest?.status;
      return s === "pending" || s === "claimed" ? 10_000 : 60_000;
    },
  });

export const useDtProposals = () =>
  useQuery({ queryKey: dtKeys.proposals(), queryFn: dtApi.proposals });
/**
 * Previous / next over a keyset-paged list: keeps the cursors of the pages already seen, so going back is free and
 * going forward asks for the page after the last row. `reset()` when a filter changes.
 */
export function useCursorPager() {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const index = cursors.length - 1;
  return {
    cursor: cursors[index],
    page: index + 1,
    hasPrev: index > 0,
    prev: () => setCursors((c) => (c.length > 1 ? c.slice(0, -1) : c)),
    next: (nextCursor: string) => setCursors((c) => [...c, nextCursor]),
    reset: () => setCursors([undefined]),
  };
}

export const useDtSignals = (cursor?: string) =>
  useQuery({
    queryKey: dtKeys.signals(cursor),
    queryFn: () => dtApi.signals(cursor),
    placeholderData: keepPreviousData,
  });
export const useDtOrders = (status: OrderFilter, cursor?: string) =>
  useQuery({
    queryKey: dtKeys.orders(status, cursor),
    queryFn: () => dtApi.orders(status, cursor),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

export const useAgentTokens = () =>
  useQuery({ queryKey: dtKeys.tokens(), queryFn: dtApi.tokens });

/** Any write refetches every day-trading query. */
export function useDtMutation<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => void qc.invalidateQueries({ queryKey: dtKeys.all }),
  });
}

export function formatPx(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  const max = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 10;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: max }).format(
    v,
  );
}

export const formatR = (v: number | null) =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}R`;

const VN = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
/** "19/12, 10:24" in Vietnam time. */
export const vnTime = (iso: string) => VN.format(new Date(iso));

/** "3 min ago", "2 h ago", "4 d ago". */
export function ago(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}
