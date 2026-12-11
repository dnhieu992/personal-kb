'use client';

import type { Holding } from '@pkb/contracts';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { usePortfolio, usePrices } from '@/features/finance/api';
import { CoinAvatar, CycleHistory, EyeToggle, Pct, Pnl, SoldBar, soldRatio, Tile } from '@/features/finance/components/bits';
import { NoteForm, TransactionForm } from '@/features/finance/components/forms';
import { formatAmount, formatPrice, formatSignedUsd, formatUsd, pnlClass } from '@/features/finance/format';
import { Dialog } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icons';
import { Alert, Loading, PageHeader } from '@/shared/ui/kit';
import { cx } from '@/shared/ui/primitives';

type SortKey = 'holding' | 'pnl';

export default function PortfolioPage({ params }: { params: { id: string } }) {
  const q = usePortfolio(params.id);
  const holdings = q.data?.holdings ?? [];
  const transactions = q.data?.transactions ?? [];
  const prices = usePrices(holdings.map((h) => h.coinId));
  const [sortBy, setSortBy] = useState<SortKey>('holding');
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [noteFor, setNoteFor] = useState<Holding | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);

  const ratios = useMemo(() => {
    const out: Record<string, ReturnType<typeof soldRatio>> = {};
    for (const h of holdings) out[h.coinId] = soldRatio(transactions.filter((t) => t.coinId === h.coinId));
    return out;
  }, [holdings, transactions]);

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <Alert>Portfolio not found.</Alert>;
  const { portfolio } = q.data;

  const px = prices.data?.prices ?? {};
  const chg = prices.data?.changes ?? {};
  const loaded = !!prices.data;
  const pnlOf = (h: Holding) => (px[h.coinId] != null ? (px[h.coinId]! - h.avgCost) * h.totalAmount : 0) + h.realizedPnl;
  const valueOf = (h: Holding) => (px[h.coinId] ?? 0) * h.totalAmount;

  const stats = holdings.map((h) => ({ coinId: h.coinId, pnl: pnlOf(h) }));
  const allTime = stats.reduce((s, x) => s + x.pnl, 0);
  const costBasis = holdings.reduce((s, h) => s + Math.max(0, h.totalCost), 0);
  const best = [...stats].sort((a, b) => b.pnl - a.pnl)[0];
  const worst = [...stats].sort((a, b) => a.pnl - b.pnl)[0];
  const held = holdings.filter((h) => h.totalAmount > 0);
  const currentValue = held.reduce((s, h) => s + valueOf(h), 0);

  const sorted = [...holdings].sort((a, b) => (sortBy === 'holding' ? valueOf(b) - valueOf(a) : pnlOf(b) - pnlOf(a)));
  const visible = filter.size ? sorted.filter((h) => filter.has(h.coinId)) : sorted;
  const allShown = holdings.length > 0 && holdings.every((h) => shown[h.coinId]);

  return (
    <div>
      <PageHeader
        back={{ href: '/my-portfolio', label: 'My Portfolio' }}
        title={portfolio.name}
        description={portfolio.description ?? undefined}
        actions={
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            <Icon name="plus" /> Add transaction
          </button>
        }
      />

      {holdings.length > 0 && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Tile label="All-time profit">{loaded ? <Pnl value={allTime} className="text-xl" /> : <span className="text-sm text-fg-muted">loading…</span>}</Tile>
          <Tile label="Current value">{loaded ? formatUsd(currentValue) : <span className="text-sm text-fg-muted">loading…</span>}</Tile>
          <Tile label="Cost basis">
            {formatUsd(costBasis)}
            {portfolio.totalCapital ? (
              <div className="text-xs font-normal text-fg-muted">
                {((costBasis / portfolio.totalCapital) * 100).toFixed(1)}% of {formatUsd(portfolio.totalCapital)}
              </div>
            ) : null}
          </Tile>
          {[
            { label: 'Best performer', x: best },
            { label: 'Worst performer', x: worst },
          ].map(({ label, x }) => (
            <Tile key={label} label={label}>
              {!loaded || !x ? (
                <span className="text-sm text-fg-muted">loading…</span>
              ) : (
                <div className="flex items-center gap-2">
                  <CoinAvatar coinId={x.coinId} />
                  <span className="text-base">{x.coinId}</span>
                  <span className={cx('ml-auto text-sm', pnlClass(x.pnl))}>{formatSignedUsd(x.pnl)}</span>
                </div>
              )}
            </Tile>
          ))}
        </div>
      )}

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="section-title">Holdings</h2>
              {holdings.length > 0 && (
                <EyeToggle
                  visible={allShown}
                  label={allShown ? 'Hide all P/L' : 'Show all P/L'}
                  onClick={() => setShown(allShown ? {} : Object.fromEntries(holdings.map((h) => [h.coinId, true])))}
                />
              )}
            </div>
            <p className="text-xs text-fg-muted">{holdings.length === 0 ? 'No holdings yet.' : `${held.length} coin${held.length === 1 ? '' : 's'}`}</p>
          </div>
          {holdings.length > 0 && (
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-subtle p-0.5 text-xs">
              <span className="px-1.5 text-fg-muted">Sort:</span>
              {(['pnl', 'holding'] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setSortBy(k)}
                  className={cx('rounded-md px-2.5 py-1 font-semibold', sortBy === k ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg')}
                >
                  {k === 'pnl' ? 'P/L' : 'Holding'} {sortBy === k ? '▼' : ''}
                </button>
              ))}
            </div>
          )}
        </div>

        {holdings.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2.5">
            <span className="mr-1 text-xs text-fg-muted">Lọc coin:</span>
            {holdings.map((h) => {
              const on = filter.has(h.coinId);
              return (
                <button
                  key={h.coinId}
                  onClick={() =>
                    setFilter((prev) => {
                      const next = new Set(prev);
                      if (on) next.delete(h.coinId);
                      else next.add(h.coinId);
                      return next;
                    })
                  }
                  className={cx('chip border', on ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-fg-muted hover:text-fg')}
                >
                  {h.coinId}
                </button>
              );
            })}
            {filter.size > 0 && (
              <button className="chip text-fg-muted hover:text-fg" onClick={() => setFilter(new Set())}>
                ✕ Xoá lọc ({visible.length})
              </button>
            )}
          </div>
        )}

        {holdings.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className="px-4 py-2.5">Coin</th>
                  <th className="px-4 py-2.5">
                    Price {loaded && <span className="ml-1 normal-case text-success-text">● live</span>}
                  </th>
                  <th className="px-4 py-2.5">Avg. buy</th>
                  <th className="cursor-pointer px-4 py-2.5" onClick={() => setSortBy('holding')}>
                    Holdings {sortBy === 'holding' ? '▼' : ''}
                  </th>
                  <th className="cursor-pointer px-4 py-2.5" onClick={() => setSortBy('pnl')}>
                    Profit / loss {sortBy === 'pnl' ? '▼' : ''}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((h) => {
                  const price = px[h.coinId];
                  const empty = h.totalAmount <= 0;
                  const ratio = ratios[h.coinId];
                  return (
                    <tr key={h.coinId} className={cx('border-b border-line last:border-0 hover:bg-subtle', empty && 'opacity-45')} title={empty ? 'Không còn nắm giữ' : undefined}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <CoinAvatar coinId={h.coinId} />
                          <Link href={`/my-portfolio/${portfolio.id}/${h.coinId}`} className="font-semibold text-fg hover:text-accent-text">
                            {h.coinId}
                          </Link>
                        </div>
                        <div className="mt-1.5 flex gap-1.5">
                          <button className={cx('btn btn-xs', h.note ? 'btn-soft' : 'btn-ghost')} onClick={() => setNoteFor(h)} title={h.note ?? 'Add note'}>
                            ✎ {h.note ? 'Note' : 'Add note'}
                          </button>
                          <button className="btn btn-xs btn-ghost" onClick={() => setHistoryFor(h.coinId)}>
                            🕘 History
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {!loaded ? (
                          <span className="text-xs text-fg-muted">loading…</span>
                        ) : price != null ? (
                          <>
                            <div>{formatPrice(price)}</div>
                            {chg[h.coinId] != null && <Pct value={chg[h.coinId]!} />}
                          </>
                        ) : (
                          <span className="text-fg-subtle">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <div>{formatPrice(h.avgCost)}</div>
                        {price != null && h.avgCost > 0 && <Pct value={((price - h.avgCost) / h.avgCost) * 100} />}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <div>{formatAmount(h.totalAmount, h.coinId)}</div>
                        {price != null && <div className="text-xs text-fg-muted">{formatUsd(price * h.totalAmount)}</div>}
                        {ratio && <SoldBar ratio={ratio} />}
                      </td>
                      <td className="px-4 py-3">
                        {loaded ? (
                          <div className="flex items-center gap-2">
                            {shown[h.coinId] ? <Pnl value={pnlOf(h)} /> : <span className="tracking-widest text-fg-subtle">••••••</span>}
                            <EyeToggle
                              visible={!!shown[h.coinId]}
                              label={shown[h.coinId] ? 'Hide P/L' : 'Show P/L'}
                              onClick={() => setShown((s) => ({ ...s, [h.coinId]: !s[h.coinId] }))}
                            />
                          </div>
                        ) : (
                          <span className="text-xs text-fg-muted">loading…</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={adding} onClose={() => setAdding(false)}>
        <TransactionForm
          portfolioId={portfolio.id}
          held={Object.fromEntries(holdings.map((h) => [h.coinId, h.totalAmount]))}
          onDone={() => setAdding(false)}
        />
      </Dialog>
      <Dialog open={!!noteFor} onClose={() => setNoteFor(null)}>
        {noteFor && <NoteForm portfolioId={portfolio.id} coinId={noteFor.coinId} current={noteFor.note} onDone={() => setNoteFor(null)} />}
      </Dialog>
      <Dialog open={!!historyFor} onClose={() => setHistoryFor(null)} wide>
        {historyFor && <CycleHistory coinId={historyFor} transactions={transactions} />}
      </Dialog>
    </div>
  );
}
