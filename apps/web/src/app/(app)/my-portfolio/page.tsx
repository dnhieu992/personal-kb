'use client';

import type { Holding, Portfolio } from '@pkb/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { financeApi, useFinanceMutation, usePortfolios, usePrices } from '@/features/finance/api';
import { Pnl } from '@/features/finance/components/bits';
import { ConfirmDelete, PortfolioForm } from '@/features/finance/components/forms';
import { formatDate, formatUsd } from '@/features/finance/format';
import { Dialog } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icons';
import { Alert, EmptyState, Loading, PageHeader } from '@/shared/ui/kit';

const allTimeProfit = (hs: Holding[], prices: Record<string, number>) =>
  hs.reduce((s, h) => s + ((prices[h.coinId] ?? h.avgCost) - h.avgCost) * h.totalAmount + h.realizedPnl, 0);

export default function MyPortfolioPage() {
  const q = usePortfolios();
  const portfolios = q.data ?? [];
  const coins = portfolios.flatMap((p) => p.holdings.filter((h) => h.totalAmount > 0).map((h) => h.coinId));
  const prices = usePrices(coins, 30_000);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Portfolio | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const del = useFinanceMutation((id: string) => financeApi.remove(id));

  return (
    <div>
      <PageHeader
        title="My Portfolio"
        description={portfolios.length ? `${portfolios.length} portfolio${portfolios.length === 1 ? '' : 's'} · crypto spot, prices live from Binance` : 'Crypto spot portfolios'}
        actions={
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Icon name="plus" /> New portfolio
          </button>
        }
      />

      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <Alert>Could not load portfolios.</Alert>
      ) : portfolios.length === 0 ? (
        <EmptyState icon="wallet" title="No portfolios yet" description="Create one, then add your buy and sell transactions." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <tr>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">All-time profit</th>
                <th className="px-4 py-2.5">Total capital</th>
                <th className="px-4 py-2.5">Current use</th>
                <th className="px-4 py-2.5">Coins holding</th>
                <th className="px-4 py-2.5">Created</th>
                <th className="w-24 px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {portfolios.map((p) => {
                const active = p.holdings.filter((h) => h.totalAmount > 0);
                const use = active.reduce((s, h) => s + h.totalCost, 0);
                const pct = p.totalCapital ? (use / p.totalCapital) * 100 : null;
                return (
                  <tr key={p.id} className="border-b border-line last:border-0 hover:bg-subtle">
                    <td className="px-4 py-3">
                      <Link href={`/my-portfolio/${p.id}`} className="font-semibold text-fg hover:text-accent-text">
                        {p.name}
                      </Link>
                      {p.description && <p className="max-w-xs truncate text-xs text-fg-muted">{p.description}</p>}
                    </td>
                    <td className="px-4 py-3">
                      {p.holdings.length === 0 ? (
                        <span className="text-fg-subtle">—</span>
                      ) : prices.data ? (
                        <Pnl value={allTimeProfit(p.holdings, prices.data.prices)} />
                      ) : (
                        <span className="text-xs text-fg-muted">loading…</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums">{p.totalCapital != null ? formatUsd(p.totalCapital) : <span className="text-fg-subtle">—</span>}</td>
                    <td className="px-4 py-3">
                      {active.length === 0 ? (
                        <span className="text-fg-subtle">—</span>
                      ) : (
                        <>
                          <div className="font-semibold tabular-nums">{formatUsd(use)}</div>
                          {pct != null && <div className="text-xs text-fg-muted">{pct.toFixed(1)}% of capital</div>}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {active.length ? <span className="font-semibold">{active.length} coin{active.length === 1 ? '' : 's'}</span> : <span className="text-fg-subtle">—</span>}
                    </td>
                    <td className="px-4 py-3 text-fg-muted">{formatDate(p.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEditing(p)} aria-label="Edit portfolio" title="Edit">
                          <Icon name="pen" />
                        </button>
                        <button className="btn btn-danger-ghost btn-icon btn-sm" onClick={() => setDeleting(p.id)} aria-label="Delete portfolio" title="Delete">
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

      <Dialog open={creating} onClose={() => setCreating(false)}>
        <PortfolioForm onDone={() => setCreating(false)} />
      </Dialog>
      <Dialog open={!!editing} onClose={() => setEditing(null)}>
        {editing && <PortfolioForm portfolio={editing} onDone={() => setEditing(null)} />}
      </Dialog>
      <Dialog open={!!deleting} onClose={() => setDeleting(null)}>
        <ConfirmDelete
          title="Delete portfolio"
          text="Delete this portfolio? All its holdings and transactions are removed."
          pending={del.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => deleting && del.mutate(deleting, { onSuccess: () => setDeleting(null) })}
        />
      </Dialog>
    </div>
  );
}
