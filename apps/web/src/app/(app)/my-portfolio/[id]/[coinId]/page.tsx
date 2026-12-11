'use client';

import { type CoinTransaction, currentCycleTransactions, isTransferTransaction } from '@pkb/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { financeApi, useFinanceMutation, usePortfolio, usePrices } from '@/features/finance/api';
import { CycleHistory, Pct, Pnl, SoldBar, soldRatio, Tile } from '@/features/finance/components/bits';
import { ConfirmDelete, TransactionForm, TransferForm } from '@/features/finance/components/forms';
import { formatAmount, formatDateTime, formatPrice, formatUsd } from '@/features/finance/format';
import { Dialog } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icons';
import { Alert, Loading, PageHeader } from '@/shared/ui/kit';
import { cx } from '@/shared/ui/primitives';

const PAGE = 10;
type Day = 'all' | 'today' | 'yesterday';

/** [start, end) of today / yesterday in the browser's timezone. */
function dayRange(now: Date, day: Exclude<Day, 'all'>) {
  const o = day === 'today' ? 0 : -1;
  return { start: new Date(now.getFullYear(), now.getMonth(), now.getDate() + o), end: new Date(now.getFullYear(), now.getMonth(), now.getDate() + o + 1) };
}

function onDay<T extends { transactedAt: string }>(txs: T[], day: Day, now: Date | null): T[] {
  if (day === 'all' || !now) return txs;
  const { start, end } = dayRange(now, day);
  return txs.filter((t) => {
    const x = new Date(t.transactedAt).getTime();
    return x >= start.getTime() && x < end.getTime();
  });
}

type BuyDay = { date: Date; count: number; amount: number; value: number; avgPrice: number };

/** Buys grouped by local day (transfer legs skipped): the largest and smallest USD days; ties go to the newer day. */
function buyDayExtremes(txs: CoinTransaction[]) {
  const by = new Map<string, BuyDay>();
  for (const t of txs) {
    if (t.type !== 'buy' || isTransferTransaction(t)) continue;
    const d = new Date(t.transactedAt);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const day = by.get(key) ?? { date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), count: 0, amount: 0, value: 0, avgPrice: 0 };
    day.count += 1;
    day.amount += t.amount;
    day.value += t.totalValue;
    by.set(key, day);
  }
  let most: BuyDay | null = null;
  let least: BuyDay | null = null;
  for (const d of by.values()) {
    d.avgPrice = d.amount > 0 ? d.value / d.amount : 0;
    const newer = (o: BuyDay) => d.date > o.date;
    if (!most || d.value > most.value || (d.value === most.value && newer(most))) most = d;
    if (!least || d.value < least.value || (d.value === least.value && newer(least))) least = d;
  }
  return { most, least };
}

function BuyDayCard({ label, day, coinId, empty }: { label: string; day: BuyDay | null; coinId: string; empty: string }) {
  return (
    <div className="card min-w-0 p-4">
      <div className="mb-2 flex justify-between text-[13px]">
        <span className="font-semibold text-success-text">{label}</span>
        <span className="text-fg-muted">{day ? `${day.count} lệnh` : ''}</span>
      </div>
      {day ? (
        <>
          <div className="text-xs text-fg-muted">{day.date.toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</div>
          <div className="text-xl font-semibold tabular-nums">{formatUsd(day.value)}</div>
          <div className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-fg-muted">
            <span>{formatAmount(day.amount, coinId)}</span>
            <span>
              Avg price: <strong className="text-fg">{formatPrice(day.avgPrice)}</strong>
            </span>
          </div>
        </>
      ) : (
        <div className="text-sm text-fg-muted">{empty}</div>
      )}
    </div>
  );
}

function Chip({ on, tone, onClick, children, disabled, title }: { on: boolean; tone: 'buy' | 'sell' | 'day'; onClick: () => void; children: React.ReactNode; disabled?: boolean; title?: string }) {
  const onCls = tone === 'buy' ? 'border-success bg-success-soft text-success-text' : tone === 'sell' ? 'border-danger bg-danger-soft text-danger-text' : 'border-accent bg-accent-soft text-accent-text';
  return (
    <button type="button" aria-pressed={on} disabled={disabled} title={title} onClick={onClick} className={cx('chip border px-3 py-1', on ? onCls : 'border-line text-fg-muted hover:text-fg')}>
      {children}
    </button>
  );
}

function pages(cur: number, total: number): (number | '…')[] {
  if (total <= 1) return [1];
  const out: (number | '…')[] = [1];
  if (cur > 3) out.push('…');
  for (let p = Math.max(2, cur - 1); p <= Math.min(total - 1, cur + 1); p++) out.push(p);
  if (cur < total - 2) out.push('…');
  out.push(total);
  return out;
}

export default function CoinPage({ params }: { params: { id: string; coinId: string } }) {
  const coinId = decodeURIComponent(params.coinId).toUpperCase();
  const router = useRouter();
  const q = usePortfolio(params.id);
  const prices = usePrices([coinId]);
  const [now, setNow] = useState<Date | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | 'buy' | 'sell'>('all');
  const [day, setDay] = useState<Day>('all');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CoinTransaction | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const del = useFinanceMutation((id: string) => financeApi.removeTx(id));

  // Today/yesterday follow the browser clock; tick each minute so midnight rolls over.
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const txs = useMemo(() => (q.data?.transactions ?? []).filter((t) => t.coinId === coinId), [q.data, coinId]);
  const cycle = useMemo(() => currentCycleTransactions(txs), [txs]);

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <Alert>Portfolio not found.</Alert>;

  const holding = q.data.holdings.find((h) => h.coinId === coinId);
  const amount = holding?.totalAmount ?? 0;
  const avgCost = holding?.avgCost ?? 0;
  const cost = holding?.totalCost ?? 0;
  const price = prices.data?.prices[coinId];
  const totalPnl = (price != null ? (price - avgCost) * amount : 0) + (holding?.realizedPnl ?? 0);
  const ratio = soldRatio(txs);

  const filtered = onDay(txs, day, now).filter((t) => typeFilter === 'all' || t.type === typeFilter);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const cur = Math.min(page, totalPages);
  const rows = filtered.slice((cur - 1) * PAGE, cur * PAGE);
  const extremes = buyDayExtremes(cycle);
  const today = now ? buyDayExtremes(onDay(cycle, 'today', now)).most : null;

  return (
    <div>
      <PageHeader
        back={{ href: `/my-portfolio/${q.data.portfolio.id}`, label: q.data.portfolio.name }}
        title={
          <span className="flex flex-wrap items-baseline gap-x-3">
            <span>{coinId}</span>
            <span className="text-[26px] tabular-nums">{price != null ? formatPrice(price) : <span className="text-base text-fg-muted">Fetching price…</span>}</span>
            {prices.data?.changes[coinId] != null && <Pct value={prices.data.changes[coinId]!} />}
          </span>
        }
        actions={
          <>
            {txs.length > 0 && (
              <button className="btn btn-secondary" onClick={() => setHistory(true)}>
                🕘 History
              </button>
            )}
            {txs.length > 0 && (
              <button className="btn btn-secondary" onClick={() => setTransfer(true)}>
                Transfer
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Icon name="plus" /> Add transaction
            </button>
          </>
        }
      />

      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Quantity">{formatAmount(amount, coinId)}</Tile>
        <Tile label="Avg. buy price">
          {formatPrice(avgCost)}
          {price != null && avgCost > 0 && (
            <div>
              <Pct value={((price - avgCost) / avgCost) * 100} arrow />
            </div>
          )}
        </Tile>
        <Tile label="Cost basis">{formatUsd(cost)}</Tile>
        <Tile label="Total profit / loss">{price != null || !amount ? <Pnl value={totalPnl} className="text-xl" /> : <span className="text-sm text-fg-muted">loading…</span>}</Tile>
      </div>

      {ratio.totalBought > 0 && (
        <div className="card mb-3 p-4">
          <div className="mb-2 text-[13px] text-fg-muted">Sold vs remaining</div>
          <SoldBar ratio={ratio} thick />
          <div className="mt-2 flex justify-between gap-4 text-sm">
            <div>
              <div className="font-semibold text-danger-text">{ratio.soldPct.toFixed(1)}% sold</div>
              <div className="text-xs text-fg-muted">{formatAmount(ratio.totalSold, coinId)}</div>
            </div>
            <div className="text-right">
              <div className="font-semibold text-success-text">{ratio.remainingPct.toFixed(1)}% remaining</div>
              <div className="text-xs text-fg-muted">{formatAmount(amount, coinId)}</div>
            </div>
          </div>
        </div>
      )}

      {now && (
        <div className="mb-6 grid gap-3 md:grid-cols-3">
          <BuyDayCard label="Today buy" day={today} coinId={coinId} empty="Hôm nay chưa có lệnh mua." />
          <BuyDayCard label="Ngày mua nhiều nhất" day={extremes.most} coinId={coinId} empty="Chưa có lệnh mua trong chu kỳ hiện tại." />
          <BuyDayCard label="Ngày mua ít nhất" day={extremes.least} coinId={coinId} empty="Chưa có lệnh mua trong chu kỳ hiện tại." />
        </div>
      )}

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="section-title">
            Transactions <span className="text-sm font-medium text-fg-muted">({filtered.length})</span>
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['buy', 'sell'] as const).map((t) => (
              <Chip
                key={t}
                tone={t}
                on={typeFilter === t}
                onClick={() => {
                  setTypeFilter((v) => (v === t ? 'all' : t));
                  setPage(1);
                }}
              >
                {t === 'buy' ? 'Buy' : 'Sell'}
              </Chip>
            ))}
            <span className="mx-1 h-4 w-px bg-line" />
            {(['today', 'yesterday'] as const).map((d) => (
              <Chip
                key={d}
                tone="day"
                on={day === d}
                disabled={!now}
                onClick={() => {
                  setDay((v) => (v === d ? 'all' : d));
                  setPage(1);
                }}
              >
                {d === 'today' ? 'Hôm nay' : 'Hôm qua'}
              </Chip>
            ))}
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="p-4 text-sm text-fg-muted">No transactions{typeFilter !== 'all' ? ` (${typeFilter})` : ''}{day !== 'all' ? ` ${day}` : ''}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Price</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Fee</th>
                  <th className="w-28 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const buy = t.type === 'buy';
                  const label = isTransferTransaction(t) ? (buy ? 'Transfer in' : 'Transfer out') : buy ? 'Buy' : 'Sell';
                  const tone = buy ? 'text-success-text' : 'text-danger-text';
                  return (
                    <tr key={t.id} className="border-b border-line last:border-0 hover:bg-subtle">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold', buy ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text')}>
                            {buy ? 'B' : 'S'}
                          </span>
                          <div>
                            <div className="font-medium">{label}</div>
                            <div className="text-xs text-fg-muted">{formatDateTime(t.transactedAt)}</div>
                            {t.note && <div className="max-w-xs truncate text-xs text-fg-subtle" title={t.note}>{t.note}</div>}
                            {t.images.length > 0 && (
                              <div className="flex gap-2 text-xs">
                                {t.images.map((src, i) => (
                                  <a key={src} href={src} target="_blank" rel="noreferrer" className="link">
                                    ảnh {i + 1}
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">{formatPrice(t.price)}</td>
                      <td className={cx('px-4 py-3 tabular-nums', tone)}>
                        <div className="font-medium">
                          {buy ? '+' : '-'}
                          {formatUsd(t.totalValue)}
                        </div>
                        <div className="text-xs">
                          {buy ? '+' : '-'}
                          {formatAmount(t.amount, coinId)}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-fg-muted">{t.fee > 0 ? formatUsd(t.fee) : '--'}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <button className="btn btn-ghost btn-sm" onClick={() => setEditing(t)}>
                            Edit
                          </button>
                          <button className="btn btn-danger-ghost btn-icon btn-sm" onClick={() => setDeleting(t.id)} aria-label="Delete transaction">
                            <Icon name="trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-center gap-1 border-t border-line p-3">
            <button className="btn btn-ghost btn-sm" disabled={cur <= 1} onClick={() => setPage(cur - 1)}>
              ← Prev
            </button>
            {pages(cur, totalPages).map((p, i) =>
              p === '…' ? (
                <span key={`e${i}`} className="px-1 text-fg-subtle">…</span>
              ) : (
                <button key={p} className={cx('btn btn-sm', p === cur ? 'btn-primary' : 'btn-ghost')} onClick={() => setPage(p)} aria-current={p === cur ? 'page' : undefined}>
                  {p}
                </button>
              ),
            )}
            <button className="btn btn-ghost btn-sm" disabled={cur >= totalPages} onClick={() => setPage(cur + 1)}>
              Next →
            </button>
          </div>
        )}
      </section>

      <Dialog open={adding} onClose={() => setAdding(false)}>
        <TransactionForm portfolioId={q.data.portfolio.id} coinId={coinId} defaultPrice={price} held={{ [coinId]: amount }} onDone={() => setAdding(false)} />
      </Dialog>
      <Dialog open={!!editing} onClose={() => setEditing(null)}>
        {editing && <TransactionForm portfolioId={q.data.portfolio.id} tx={editing} onDone={() => setEditing(null)} />}
      </Dialog>
      <Dialog open={!!deleting} onClose={() => setDeleting(null)}>
        <ConfirmDelete
          title="Delete transaction"
          text="Delete this transaction? The holding is recalculated from the remaining ones."
          pending={del.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => deleting && del.mutate(deleting, { onSuccess: () => setDeleting(null) })}
        />
      </Dialog>
      <Dialog open={history} onClose={() => setHistory(false)} wide>
        <CycleHistory coinId={coinId} transactions={txs} />
      </Dialog>
      <Dialog open={transfer} onClose={() => setTransfer(false)}>
        <TransferForm
          portfolioId={q.data.portfolio.id}
          coinId={coinId}
          available={amount}
          onDone={({ targetId, full }) => {
            setTransfer(false);
            if (full) router.push(`/my-portfolio/${targetId}/${coinId}`);
          }}
        />
      </Dialog>
    </div>
  );
}
