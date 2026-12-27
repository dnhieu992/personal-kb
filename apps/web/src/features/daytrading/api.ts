import type {
  AgentScope,
  AgentToken,
  AgentTokenCreated,
  DtAnalysis,
  DtAnalysisInput,
  DtAutoSet,
  DtAutoState,
  DtCandle,
  DtChartInterval,
  DtCoinStats,
  DtExchangeStatus,
  DtFacts,
  DtLimitBuy,
  DtOrder,
  DtOrdersSummary,
  DtOverview,
  DtPlaceOrder,
  DtPosition,
  DtPriceDay,
  DtPrices,
  DtSetExits,
  DtSignalDetail,
  DtSizeRow,
  DtSizeSetup,
  DtWatchItem,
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

/** The Order history range: the last 24 hours / 7 / 30 days up to now, or two local times picked by hand. */
export type OrderRange =
  { key: "24h" | "7d" | "30d" } | { key: "custom"; from: string; to: string };
const SPAN = {
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};
/** The range as the API takes it, worked out when asked (a relative one moves with the clock). */
export function rangeQuery(
  r: OrderRange,
  now = Date.now(),
): { from?: string; to?: string } {
  if (r.key !== "custom")
    return { from: new Date(now - SPAN[r.key]).toISOString() };
  return {
    from: new Date(r.from).toISOString(),
    to: new Date(r.to).toISOString(),
  };
}
const rangeKey = (r: OrderRange) =>
  r.key === "custom" ? `${r.from}|${r.to}` : r.key;

export const dtApi = {
  overview: () => http.get<DtOverview>("/daytrading/overview"),
  signal: (id: string) => http.get<DtSignalDetail>(`/daytrading/signals/${id}`),
  orders: (status: OrderFilter, range: OrderRange, cursor?: string) =>
    http.get<Page<DtOrder>>("/daytrading/orders", {
      status,
      limit: PAGE_SIZE,
      ...rangeQuery(range),
      ...(cursor ? { cursor } : {}),
    }),
  /** One coin's bought orders, newest first (its chart marks them). */
  coinOrders: (symbol: string) =>
    http.get<Page<DtOrder>>("/daytrading/orders", { symbol, limit: 100 }),
  summary: (range: OrderRange) =>
    http.get<DtOrdersSummary>("/daytrading/orders/summary", rangeQuery(range)),
  /** DCA runs: each coin's buys from the first while not held until all are sold */
  positions: (status: OrderFilter, range: OrderRange, cursor?: string) =>
    http.get<Page<DtPosition>>("/daytrading/orders/positions", {
      status,
      limit: PAGE_SIZE,
      ...rangeQuery(range),
      ...(cursor ? { cursor } : {}),
    }),
  place: (v: DtPlaceOrder) => http.post<DtOrder>("/daytrading/orders", v),
  /** a limit buy without a signal (Setup → Limit buys) */
  limitBuy: (v: DtLimitBuy) =>
    http.post<DtOrder>("/daytrading/orders/limit", v),
  /** every limit buy waiting to fill, wherever it was placed */
  waiting: () => http.get<DtOrder[]>("/daytrading/orders/waiting"),
  close: ({ id, reason }: { id: string; reason?: string }) =>
    http.post<DtOrder>(`/daytrading/orders/${id}/close`, { reason }),
  /** only the exit given changes: a price sets it, null removes it */
  setExits: ({ id, ...body }: DtSetExits & { id: string }) =>
    http.post<DtOrder>(`/daytrading/orders/${id}/exits`, body),
  prices: (symbols: string[]) =>
    http.get<DtPrices>("/daytrading/prices", { symbols: symbols.join(",") }),
  exchange: () => http.get<DtExchangeStatus>("/daytrading/exchange"),
  /** 24h / 7d / 30d moves of the coins of the list (from Binance, refreshed every few minutes) */
  coinStats: () => http.get<DtCoinStats[]>("/daytrading/coins/stats"),
  /** how each coin has moved: falls, recoveries, daily range, link with BTC */
  coinFacts: () => http.get<DtFacts>("/daytrading/coins/facts"),
  /** one coin's days (open, high, low, close, swing from the open), newest first */
  priceDays: (symbol: string, days: number) =>
    http.get<DtPriceDay[]>("/daytrading/price-days", { symbol, days }),
  /** a coin's last 90 candles in one timeframe, oldest first, the last one still open */
  candles: (symbol: string, interval: DtChartInterval) =>
    http.get<DtCandle[]>("/daytrading/candles", { symbol, interval }),
  setup: () => http.get<DtSizeSetup>("/daytrading/setup"),
  putGlobal: (v: { row: DtSizeRow }) =>
    http.put<DtSizeSetup>("/daytrading/setup", v),
  putCoin: (v: { symbol: string; row: DtSizeRow }) =>
    http.put<DtSizeSetup>(`/daytrading/setup/${v.symbol}`, { row: v.row }),
  removeCoin: (symbol: string) =>
    http.del<DtSizeSetup>(`/daytrading/setup/${symbol}`),
  watchlist: () => http.get<DtWatchItem[]>("/daytrading/watchlist"),
  watchAdd: (symbol: string) =>
    http.post<DtWatchItem[]>("/daytrading/watchlist", { symbol }),
  /** switch a coin's analysis on or off, or rate it (0 to 5 stars) */
  watchSet: ({
    symbol,
    ...body
  }: {
    symbol: string;
    enabled?: boolean;
    rating?: number;
  }) => http.patch<DtWatchItem[]>(`/daytrading/watchlist/${symbol}`, body),
  watchRemove: (symbol: string) =>
    http.del<DtWatchItem[]>(`/daytrading/watchlist/${symbol}`),
  autoSet: ({ symbol, ...body }: DtAutoSet & { symbol: string }) =>
    http.put<DtAutoState>(`/daytrading/watchlist/${symbol}/auto`, body),
  autoStop: () => http.post<DtAutoState>("/daytrading/auto/stop"),
  /** your own analyses, newest first */
  analyses: (cursor?: string) =>
    http.get<Page<DtAnalysis>>("/daytrading/analyses", {
      limit: PAGE_SIZE,
      cursor,
    }),
  analysisAdd: (v: DtAnalysisInput) =>
    http.post<DtAnalysis>("/daytrading/analyses", v),
  analysisUpdate: ({ id, ...body }: DtAnalysisInput & { id: string }) =>
    http.put<DtAnalysis>(`/daytrading/analyses/${id}`, body),
  analysisRemove: (id: string) => http.del(`/daytrading/analyses/${id}`),
  tokens: () => http.get<AgentToken[]>("/agent-tokens"),
  createToken: (v: { name: string; scopes: AgentScope[] }) =>
    http.post<AgentTokenCreated>("/agent-tokens", v),
  revokeToken: (id: string) =>
    http.post<AgentToken>(`/agent-tokens/${id}/revoke`),
};

export const dtKeys = {
  all: ["daytrading"] as const,
  overview: () => ["daytrading", "overview"] as const,
  signal: (id: string) => ["daytrading", "signal", id] as const,
  orders: (status: OrderFilter, range: OrderRange, cursor?: string) =>
    ["daytrading", "orders", status, rangeKey(range), cursor ?? ""] as const,
  summary: (range: OrderRange) =>
    ["daytrading", "orders-summary", rangeKey(range)] as const,
  coinOrders: (symbol: string) =>
    ["daytrading", "orders", "coin", symbol] as const,
  positions: (status: OrderFilter, range: OrderRange, cursor?: string) =>
    ["daytrading", "positions", status, rangeKey(range), cursor ?? ""] as const,
  waiting: () => ["daytrading", "orders-waiting"] as const,
  exchange: () => ["daytrading", "exchange"] as const,
  coinStats: () => ["daytrading", "coin-stats"] as const,
  coinFacts: () => ["daytrading", "coin-facts"] as const,
  priceDays: (symbol: string, days: number) =>
    ["daytrading", "price-days", symbol, days] as const,
  candles: (symbol: string, interval: DtChartInterval) =>
    ["daytrading", "candles", symbol, interval] as const,
  prices: (symbols: string[]) => ["daytrading", "prices", ...symbols] as const,
  setup: () => ["daytrading", "setup"] as const,
  watchlist: () => ["daytrading", "watchlist"] as const,
  analyses: (cursor?: string) =>
    ["daytrading", "analyses", cursor ?? ""] as const,
  tokens: () => ["daytrading", "agent-tokens"] as const,
};

export const useDtOverview = () =>
  useQuery({
    queryKey: dtKeys.overview(),
    queryFn: dtApi.overview,
    refetchInterval: 60_000,
  });

/** A signal with its 30m chart and analysis (only fetched when its chart is opened). */
export const useDtSignal = (id: string | null) =>
  useQuery({
    queryKey: dtKeys.signal(id ?? ""),
    queryFn: () => dtApi.signal(id!),
    enabled: !!id,
  });

export const useDtExchange = () =>
  useQuery({
    queryKey: dtKeys.exchange(),
    queryFn: dtApi.exchange,
    refetchInterval: 60_000,
  });

export const useDtCoinStats = () =>
  useQuery({
    queryKey: dtKeys.coinStats(),
    queryFn: dtApi.coinStats,
    refetchInterval: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

/** Measured weekly on the server (only fetched while a profile is open). */
export const useDtCoinFacts = () =>
  useQuery({ queryKey: dtKeys.coinFacts(), queryFn: dtApi.coinFacts });

/** One coin's daily history (only fetched while its history is open). */
export const useDtPriceDays = (symbol: string, days: number) =>
  useQuery({
    queryKey: dtKeys.priceDays(symbol, days),
    queryFn: () => dtApi.priceDays(symbol, days),
  });

/** A coin's chart, followed live while it is open. */
export const useDtCandles = (symbol: string, interval: DtChartInterval) =>
  useQuery({
    queryKey: dtKeys.candles(symbol, interval),
    queryFn: () => dtApi.candles(symbol, interval),
    refetchInterval: 10_000,
  });

/** One coin's bought orders, for the open positions its chart marks. */
export const useDtCoinOrders = (symbol: string) =>
  useQuery({
    queryKey: dtKeys.coinOrders(symbol),
    queryFn: () => dtApi.coinOrders(symbol),
    refetchInterval: 30_000,
  });

export const useDtSetup = () =>
  useQuery({ queryKey: dtKeys.setup(), queryFn: dtApi.setup });

export const useDtWatchlist = () =>
  useQuery({ queryKey: dtKeys.watchlist(), queryFn: dtApi.watchlist });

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

export const useDtOrders = (
  status: OrderFilter,
  range: OrderRange,
  cursor?: string,
) =>
  useQuery({
    queryKey: dtKeys.orders(status, range, cursor),
    queryFn: () => dtApi.orders(status, range, cursor),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

export const useDtPositions = (
  status: OrderFilter,
  range: OrderRange,
  cursor?: string,
) =>
  useQuery({
    queryKey: dtKeys.positions(status, range, cursor),
    queryFn: () => dtApi.positions(status, range, cursor),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

/** Limit buys waiting to fill; the minute sync moves a filled one to the order history. */
export const useDtWaiting = () =>
  useQuery({
    queryKey: dtKeys.waiting(),
    queryFn: dtApi.waiting,
    refetchInterval: 30_000,
  });

export const useDtSummary = (range: OrderRange) =>
  useQuery({
    queryKey: dtKeys.summary(range),
    queryFn: () => dtApi.summary(range),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

/** Live last prices of these pairs from the exchange, every 3 s while the page is open (none asked: no request). */
export function useDtPrices(symbols: string[]) {
  const list = [...new Set(symbols)].sort();
  return useQuery({
    queryKey: dtKeys.prices(list),
    queryFn: () => dtApi.prices(list),
    enabled: list.length > 0,
    refetchInterval: 3_000,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export const useDtAnalyses = (cursor?: string) =>
  useQuery({
    queryKey: dtKeys.analyses(cursor),
    queryFn: () => dtApi.analyses(cursor),
    placeholderData: keepPreviousData,
  });

export const useAgentTokens = () =>
  useQuery({ queryKey: dtKeys.tokens(), queryFn: dtApi.tokens });

/** Any write refetches every day-trading query. */
export function useDtMutation<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // also after an error: part of it may have gone through
    onSettled: () => void qc.invalidateQueries({ queryKey: dtKeys.all }),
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

const coinOf = (s: string) => s.replace(/USDT$/, "");
export { coinOf as coin };

/** The default size of an order (only fills the size in, never a cap): the coin's own row, else the global row. */
export function defaultSizeFor(
  setup: DtSizeSetup | undefined,
  symbol: string,
  risk: keyof DtSizeRow,
): number | null {
  if (!setup) return null;
  return (setup.coins.find((c) => c.symbol === symbol)?.row ??
    setup.global.row)[risk];
}

export const usdt = (v: number | null) =>
  v == null
    ? "—"
    : `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v)} USDT`;
