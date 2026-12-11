'use client';

import { aggregateByCoin, type CoinPosition, type PortfolioSummary } from '@pkb/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { usePortfolios, usePrices } from '@/features/finance/api';
import { AssetCard } from '@/features/finance/components/AssetCard';
import { Donut, PALETTE } from '@/features/finance/components/Donut';
import { formatAmount, formatSignedUsd, formatUsd, pnlClass } from '@/features/finance/format';
import { Icon } from '@/shared/ui/icons';
import { Alert, EmptyState, Loading, PageHeader, ProgressBar } from '@/shared/ui/kit';
import { cx } from '@/shared/ui/primitives';

/**
 * Finance overview — port of market-analysis "/" without the trading parts (orders, exchange P/L,
 * analysis feed, the Trading/Bitget/MEXC buckets of the asset book). Everything here comes from My Portfolio, priced live from Binance.
 */

const POLL_MS = 15_000;
const STABLE = new Set(['USDT', 'USDC', 'BUSD', 'DAI', 'TUSD', 'FDUSD']);
const GOALS = [
  { coinId: 'BTC', target: 1 },
  { coinId: 'ETH', target: 10 },
];

/** The BTC/ETH goals follow the long-term DCA portfolio ("BTC&ETH…"); without one, every portfolio counts. */
function accumulationSource(portfolios: PortfolioSummary[]): { portfolios: PortfolioSummary[]; label: string } {
  const dca = portfolios.find((p) => /btc.*eth/i.test(p.name));
  return dca ? { portfolios: [dca], label: dca.name } : { portfolios, label: 'all portfolios' };
}

type Priced = CoinPosition & { value: number; change24h: number; change24hUsd: number; pnl: number; pnlPct: number };

function price(positions: CoinPosition[], prices: Record<string, number>, changes: Record<string, number>): Priced[] {
  return positions.map((p) => {
    const stable = STABLE.has(p.coinId);
    const px = stable ? 1 : prices[p.coinId];
    // No quote yet (or not on Binance): value at cost so totals do not swing to zero.
    const value = px != null ? px * p.totalAmount : Math.max(0, p.totalCost);
    const change24h = stable ? 0 : changes[p.coinId] ?? 0;
    const prev = value / (1 + change24h / 100);
    return {
      ...p,
      value,
      change24h,
      change24hUsd: value - prev,
      pnl: value - p.totalCost + p.realizedPnl,
      pnlPct: p.totalCost > 0 ? ((value - p.totalCost) / p.totalCost) * 100 : 0,
    };
  });
}

function Card({ href, children }: { href?: string; children: React.ReactNode }) {
  return href ? (
    <Link href={href} className="card card-interactive block min-w-0 p-5">
      {children}
    </Link>
  ) : (
    <div className="card min-w-0 p-5">{children}</div>
  );
}

function GoalCard({ coinId, target, amount, cost, livePrice, href, source }: { coinId: string; target: number; amount: number; cost: number; livePrice?: number; href?: string; source: string }) {
  const pct = Math.min((amount / target) * 100, 100);
  const avg = amount > 0 ? cost / amount : 0;
  const remaining = Math.max(target - amount, 0);
  const fmt = (v: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 8 }).format(v);
  return (
    <Card href={href}>
      <p className="text-[13px] font-medium text-fg-muted">{coinId} Accumulated</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{amount > 0 ? `${fmt(amount)} ${coinId}` : '--'}</p>
      {livePrice != null && avg > 0 && (
        <p className="mt-1 text-xs text-fg-muted">
          Avg <span className="text-fg">{formatUsd(avg)}</span> · Now <span className="text-fg">{formatUsd(livePrice)}</span> ·{' '}
          <span className={cx('font-semibold', pnlClass(livePrice - avg))}>
            {livePrice >= avg ? '+' : ''}
            {(((livePrice - avg) / avg) * 100).toFixed(2)}%
          </span>
        </p>
      )}
      <p className="mt-1 text-xs text-fg-muted">
        {pct.toFixed(2)}% toward {target} {coinId}
        {cost > 0 && ` · ${formatUsd(cost)} invested`}
      </p>
      <ProgressBar value={pct / 100} className="mt-3" />
      <p className="mt-1.5 text-xs text-fg-subtle">
        {remaining > 0 ? `${fmt(remaining)} ${coinId} remaining` : 'Goal reached!'} · {source}
      </p>
    </Card>
  );
}

function Panel({ title, tone, children }: { title: React.ReactNode; tone?: 'up' | 'down'; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line p-4">
      <h3 className={cx('mb-2 text-sm font-semibold', tone === 'up' ? 'text-success-text' : tone === 'down' ? 'text-danger-text' : 'text-fg')}>{title}</h3>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Row({ p, cells }: { p: Priced; cells: React.ReactNode[] }) {
  const router = useRouter();
  return (
    <button
      onClick={() => router.push(`/my-portfolio/${p.portfolioId}/${p.coinId}`)}
      className="grid w-full grid-cols-[4.5rem_1fr_auto] items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
    >
      <span className="font-semibold">{p.coinId}</span>
      {cells}
    </button>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-2 py-1.5 text-sm text-fg-subtle">{children}</p>;

export default function FinanceOverviewPage() {
  const q = usePortfolios();
  const portfolios = q.data ?? [];
  const positions = aggregateByCoin(portfolios).filter((p) => p.totalAmount > 0 || p.realizedPnl !== 0);
  const prices = usePrices(positions.filter((p) => !STABLE.has(p.coinId) && p.totalAmount > 0).map((p) => p.coinId), POLL_MS);

  if (q.isLoading) return <Loading />;
  if (q.error) return <Alert>Could not load portfolios.</Alert>;
  if (portfolios.length === 0)
    return (
      <>
        <PageHeader title="Finance overview" />
        <EmptyState icon="wallet" title="No portfolios yet" description="Create one in My Portfolio — this page sums them up." action={<Link href="/my-portfolio" className="btn btn-primary">Open My Portfolio</Link>} />
      </>
    );

  const loaded = !!prices.data;
  const px = prices.data?.prices ?? {};
  const priced = price(positions, px, prices.data?.changes ?? {});
  const held = priced.filter((p) => p.totalAmount > 0);

  const totalValue = held.reduce((s, p) => s + p.value, 0);
  const totalCost = priced.reduce((s, p) => s + p.totalCost, 0);
  const gross = priced.reduce((s, p) => s + p.grossInvested, 0);
  const realized = priced.reduce((s, p) => s + p.realizedPnl, 0);
  const allTime = totalValue - totalCost + realized;
  const allTimePct = gross > 0 ? (allTime / gross) * 100 : 0;
  const change24h = held.reduce((s, p) => s + p.change24hUsd, 0);
  const change24hPct = totalValue - change24h > 0 ? (change24h / (totalValue - change24h)) * 100 : 0;
  const cash = held.filter((p) => STABLE.has(p.coinId)).reduce((s, p) => s + p.value, 0);

  const capital = portfolios.reduce((s, p) => s + (p.totalCapital ?? 0), 0);
  const inUse = portfolios.reduce((s, p) => s + p.holdings.filter((h) => h.totalAmount > 0).reduce((a, h) => a + h.totalCost, 0), 0);

  const byValue = [...held].sort((a, b) => b.value - a.value);
  const slices = [...byValue.slice(0, 4).map((p) => ({ name: p.coinId, value: p.value }))];
  const other = byValue.slice(4).reduce((s, p) => s + p.value, 0);
  if (other > 0) slices.push({ name: 'Other', value: other });

  const crypto = priced.filter((p) => !STABLE.has(p.coinId));
  const byPnl = [...crypto].sort((a, b) => b.pnl - a.pnl);
  const gainers = byPnl.filter((p) => p.pnl > 0).slice(0, 5);
  const losers = byPnl.filter((p) => p.pnl < 0).slice(-5).reverse();
  const highProfit = crypto.filter((p) => p.totalAmount > 0 && p.pnlPct > 30).sort((a, b) => b.pnlPct - a.pnlPct);
  const deepLoss = crypto.filter((p) => p.totalAmount > 0 && p.pnlPct <= -30).sort((a, b) => a.pnlPct - b.pnlPct);

  const acc = accumulationSource(portfolios);
  const accPositions = aggregateByCoin(acc.portfolios);
  const up24 = change24h >= 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finance overview"
        description={`${portfolios.length} portfolio${portfolios.length === 1 ? '' : 's'} · prices live from Binance, refreshed every ${POLL_MS / 1000}s`}
        actions={
          <Link href="/my-portfolio" className="btn btn-secondary">
            <Icon name="wallet" /> My Portfolio
          </Link>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        {GOALS.map((g) => {
          const pos = accPositions.find((p) => p.coinId === g.coinId);
          return (
            <GoalCard
              key={g.coinId}
              coinId={g.coinId}
              target={g.target}
              amount={pos?.totalAmount ?? 0}
              cost={pos?.totalCost ?? 0}
              livePrice={px[g.coinId]}
              href={pos ? `/my-portfolio/${pos.portfolioId}/${g.coinId}` : undefined}
              source={acc.label}
            />
          );
        })}
        <Card href="/my-portfolio">
          <p className="text-[13px] font-medium text-fg-muted">Capital in use</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{formatUsd(inUse)}</p>
          <p className="mt-1 text-xs text-fg-muted">{capital > 0 ? `${((inUse / capital) * 100).toFixed(1)}% of ${formatUsd(capital)} planned capital` : 'Set a total capital on your portfolios to track this.'}</p>
          {capital > 0 && <ProgressBar value={inUse / capital} className="mt-3" />}
          <p className="mt-1.5 text-xs text-fg-subtle">Cost basis of open positions · all portfolios</p>
        </Card>
      </div>

      <AssetCard prices={px} loaded={loaded} />

      <section className="card p-5 sm:p-6">
        <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="eyebrow">Total net worth · all portfolios</p>
            <p className="mt-1 text-[34px] font-semibold leading-tight tabular-nums">{loaded ? formatUsd(totalValue) : '—'}</p>
            {loaded && (
              <div className="mt-2 flex flex-wrap gap-2">
                <span className={cx('chip', up24 ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text')}>
                  {up24 ? '▲' : '▼'} {formatSignedUsd(change24h)}
                </span>
                <span className={cx('chip', up24 ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text')}>
                  {up24 ? '+' : ''}
                  {change24hPct.toFixed(2)}% · 24h
                </span>
              </div>
            )}
            <p className="eyebrow mt-6">All-time P&amp;L</p>
            <p className={cx('mt-1 text-2xl font-semibold tabular-nums', pnlClass(allTime))}>
              {loaded ? (
                <>
                  {formatSignedUsd(allTime)}{' '}
                  <span className="text-base font-medium">
                    ({allTime >= 0 ? '+' : ''}
                    {allTimePct.toFixed(1)}%)
                  </span>
                </>
              ) : (
                '—'
              )}
            </p>
            <p className="text-xs text-fg-subtle">Unrealized + realized, against {formatUsd(gross)} ever invested · open cycles only</p>
            <div className="mt-5 grid grid-cols-3 gap-3">
              {[
                ['Portfolios', String(portfolios.length)],
                ['Holdings', String(held.length)],
                ['Cash', loaded ? formatUsd(cash).replace(/\.\d+$/, '') : '—'],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-subtle px-3 py-2.5">
                  <p className="text-xs text-fg-muted">{k}</p>
                  <p className="text-lg font-semibold tabular-nums">{v}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="section-title mb-3">Asset allocation</h3>
            {loaded && slices.length ? (
              <div className="flex flex-wrap items-center gap-6">
                <Donut slices={slices} />
                <ul className="min-w-[10rem] flex-1 space-y-1.5 text-sm">
                  {slices.map((s, i) => (
                    <li key={s.name} className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                      <span className="flex-1">{s.name}</span>
                      <span className="tabular-nums text-fg-muted">{totalValue > 0 ? Math.round((s.value / totalValue) * 100) : 0}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-fg-muted">{loaded ? 'No holdings.' : 'loading…'}</p>
            )}
          </div>
        </div>

        {loaded && (
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <Panel title="Top holdings">
              {byValue.slice(0, 5).map((p) => (
                <Row
                  key={p.coinId}
                  p={p}
                  cells={[
                    <span key="v" className="text-right tabular-nums">{formatUsd(p.value)}</span>,
                    <span key="c" className={cx('w-16 text-right text-xs font-semibold tabular-nums', pnlClass(p.change24h))}>
                      {p.change24h >= 0 ? '+' : ''}
                      {p.change24h.toFixed(1)}%
                    </span>,
                  ]}
                />
              ))}
            </Panel>
            <Panel title="▲ Top gainers" tone="up">
              {gainers.length ? gainers.map((p) => (
                <Row key={p.coinId} p={p} cells={[<span key="v" className="text-right font-semibold tabular-nums text-success-text">{formatSignedUsd(p.pnl)}</span>, <span key="a" className="w-24 text-right text-xs text-fg-muted tabular-nums">{formatAmount(+p.totalAmount.toPrecision(6))}</span>]} />
              )) : <Empty>No coin in profit.</Empty>}
            </Panel>
            <Panel title="▼ Top losers" tone="down">
              {losers.length ? losers.map((p) => (
                <Row key={p.coinId} p={p} cells={[<span key="v" className="text-right font-semibold tabular-nums text-danger-text">{formatSignedUsd(p.pnl)}</span>, <span key="a" className="w-24 text-right text-xs text-fg-muted tabular-nums">{formatAmount(+p.totalAmount.toPrecision(6))}</span>]} />
              )) : <Empty>No coin at a loss.</Empty>}
            </Panel>
            <Panel title="▲ High profit > 30%" tone="up">
              {highProfit.length ? highProfit.map((p) => (
                <Row key={p.coinId} p={p} cells={[<span key="v" className="text-right font-semibold tabular-nums text-success-text">+{p.pnlPct.toFixed(1)}%</span>, <span key="a" className="w-24 text-right text-xs text-fg-muted tabular-nums">{formatUsd(p.value)}</span>]} />
              )) : <Empty>No holdings above 30% profit.</Empty>}
            </Panel>
            <Panel title={`▼ Holding losers ≤ -30% (${deepLoss.length})`} tone="down">
              {deepLoss.length ? deepLoss.map((p) => (
                <Row key={p.coinId} p={p} cells={[<span key="v" className="text-right font-semibold tabular-nums text-danger-text">{p.pnlPct.toFixed(1)}%</span>, <span key="a" className="w-24 text-right text-xs text-fg-muted tabular-nums">{formatUsd(p.value)}</span>]} />
              )) : <Empty>No holdings down 30% or more.</Empty>}
            </Panel>
          </div>
        )}
      </section>
    </div>
  );
}
