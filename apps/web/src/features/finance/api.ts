import type {
  AssetCategoryInput,
  AssetSummary,
  AssetTransactionInput,
  CoinTransaction,
  Portfolio,
  PortfolioDetail,
  PortfolioInput,
  PortfolioSummary,
  TransactionInput,
  TransactionUpdate,
  TransferInput,
} from '@pkb/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '@/shared/http';

export const financeApi = {
  list: () => http.get<PortfolioSummary[]>('/finance/portfolios'),
  detail: (id: string) => http.get<PortfolioDetail>(`/finance/portfolios/${id}`),
  create: (input: PortfolioInput) => http.post<Portfolio>('/finance/portfolios', input),
  update: (id: string, input: PortfolioInput) => http.patch<Portfolio>(`/finance/portfolios/${id}`, input),
  remove: (id: string) => http.del(`/finance/portfolios/${id}`),
  addTx: (portfolioId: string, input: TransactionInput) => http.post<CoinTransaction>(`/finance/portfolios/${portfolioId}/transactions`, input),
  updateTx: (id: string, input: TransactionUpdate) => http.patch<CoinTransaction>(`/finance/transactions/${id}`, input),
  removeTx: (id: string) => http.del(`/finance/transactions/${id}`),
  setNote: (portfolioId: string, coinId: string, note: string | null) =>
    http.put(`/finance/portfolios/${portfolioId}/notes/${coinId}`, { note }),
  transfer: (portfolioId: string, input: TransferInput) => http.post(`/finance/portfolios/${portfolioId}/transfer`, input),
  assets: () => http.get<AssetSummary>('/finance/assets'),
  addAssetTx: (input: AssetTransactionInput) => http.post('/finance/assets/transactions', input),
  removeAssetTx: (id: string) => http.del(`/finance/assets/transactions/${id}`),
  addCategory: (input: AssetCategoryInput) => http.post('/finance/assets/categories', input),
  removeCategory: (id: string) => http.del(`/finance/assets/categories/${id}`),
};

export const financeKeys = {
  all: ['finance'] as const,
  list: () => ['finance', 'list'] as const,
  detail: (id: string) => ['finance', 'detail', id] as const,
  assets: () => ['finance', 'assets'] as const,
};

/** The asset ledger summary; refetched with the overview's poll so P/L follows the portfolios. */
export const useAssetSummary = () => useQuery({ queryKey: financeKeys.assets(), queryFn: financeApi.assets, refetchInterval: 15_000 });

export const usePortfolios = () => useQuery({ queryKey: financeKeys.list(), queryFn: financeApi.list });
export const usePortfolio = (id: string) => useQuery({ queryKey: financeKeys.detail(id), queryFn: () => financeApi.detail(id) });

/** Any write: every finance query is refetched (holdings are derived from the ledger server-side). */
export function useFinanceMutation<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: financeKeys.all }) });
}

export type Prices = { prices: Record<string, number>; changes: Record<string, number> };

async function ticker(symbols: string[]): Promise<{ symbol: string; lastPrice: string; priceChangePercent: string }[]> {
  const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`);
  if (!res.ok) throw new Error(`Binance ${res.status}`);
  return res.json();
}

/** Spot prices + 24h change from Binance (COINUSDT). One unknown symbol fails a batch, so retry one by one. */
async function fetchPrices(coins: string[]): Promise<Prices> {
  const out: Prices = { prices: {}, changes: {} };
  if (!coins.length) return out;
  let rows: Awaited<ReturnType<typeof ticker>> = [];
  try {
    rows = await ticker(coins.map((c) => `${c}USDT`));
  } catch {
    const each = await Promise.allSettled(coins.map((c) => ticker([`${c}USDT`])));
    rows = each.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  }
  for (const r of rows) {
    const coin = r.symbol.replace(/USDT$/, '');
    out.prices[coin] = Number(r.lastPrice);
    out.changes[coin] = Number(r.priceChangePercent);
  }
  return out;
}

/** Live prices, refreshed every 5 s while the page is open. */
export function usePrices(coins: string[], refetchInterval: number | false = 5000) {
  const key = [...new Set(coins)].sort();
  return useQuery({
    queryKey: ['binance-prices', key],
    queryFn: () => fetchPrices(key),
    refetchInterval,
    staleTime: 4000,
  });
}
