'use client';

import { buildCycles, type CoinTransaction, isTransferTransaction } from '@pkb/contracts';
import { useMemo } from 'react';
import { Icon } from '@/shared/ui/icons';
import { cx } from '@/shared/ui/primitives';
import { formatAmount, formatDateTime, formatPrice, formatSignedUsd, formatUsd, pnlClass } from '../format';

/** Sold vs remaining out of every unit ever bought (a transfer out leaves the book, it is not a sale). */
export type SoldRatio = { totalBought: number; totalSold: number; soldPct: number; remainingPct: number };

export function soldRatio(txs: CoinTransaction[]): SoldRatio {
  let totalBought = 0;
  let totalSold = 0;
  for (const t of txs) {
    if (t.type === 'buy') totalBought += t.amount;
    else if (isTransferTransaction(t)) totalBought -= t.amount;
    else totalSold += t.amount;
  }
  const soldPct = totalBought > 0 ? Math.min(100, Math.max(0, (totalSold / totalBought) * 100)) : 0;
  return { totalBought, totalSold, soldPct, remainingPct: 100 - soldPct };
}

export function SoldBar({ ratio, thick }: { ratio: SoldRatio; thick?: boolean }) {
  if (ratio.totalBought <= 0) return null;
  return (
    <div
      className={cx('flex overflow-hidden rounded-full bg-emphasis', thick ? 'h-2.5' : 'mt-1.5 h-1 min-w-[56px]')}
      role="img"
      aria-label={`${ratio.soldPct.toFixed(0)}% sold, ${ratio.remainingPct.toFixed(0)}% remaining`}
      title={`Đã bán ${ratio.soldPct.toFixed(1)}% · Còn lại ${ratio.remainingPct.toFixed(1)}%`}
    >
      {ratio.soldPct > 0 && <div className="bg-danger" style={{ width: `${ratio.soldPct}%` }} />}
      {ratio.remainingPct > 0 && <div className="bg-success" style={{ width: `${ratio.remainingPct}%` }} />}
    </div>
  );
}

export function Pnl({ value, className }: { value: number; className?: string }) {
  return <span className={cx('font-semibold tabular-nums', pnlClass(value), className)}>{formatSignedUsd(value)}</span>;
}

export function Pct({ value, arrow }: { value: number; arrow?: boolean }) {
  return (
    <span className={cx('text-xs font-semibold tabular-nums', pnlClass(value))}>
      {arrow ? (value >= 0 ? '▲ ' : '▼ ') : value >= 0 ? '+' : ''}
      {(arrow ? Math.abs(value) : value).toFixed(2)}%
    </span>
  );
}

export function CoinAvatar({ coinId, size = 28 }: { coinId: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-warning-soft text-[11px] font-bold text-warning-text"
      style={{ width: size, height: size }}
    >
      {coinId.slice(0, 1)}
    </span>
  );
}

export function EyeToggle({ visible, onClick, label }: { visible: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} aria-pressed={visible} className="inline-flex text-fg-subtle hover:text-fg">
      {visible ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
      )}
    </button>
  );
}

/** Small stat tile used across the three portfolio pages. */
export function Tile({ label, children, className, aside }: { label: string; children: React.ReactNode; className?: string; aside?: React.ReactNode }) {
  return (
    <div className={cx('card min-w-0 p-4', className)}>
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px] text-fg-muted">
        <span>{label}</span>
        {aside}
      </div>
      <div className="text-xl font-semibold tabular-nums text-fg">{children}</div>
    </div>
  );
}

/** Every buy → sell-to-zero cycle of one coin ("chu kì đã đầu tư"). */
export function CycleHistory({ coinId, transactions }: { coinId: string; transactions: CoinTransaction[] }) {
  const cycles = useMemo(() => buildCycles(transactions.filter((t) => t.coinId === coinId)), [coinId, transactions]);
  const closedPnl = cycles.reduce((s, c) => s + (c.pnl ?? 0), 0);
  return (
    <div className="p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="clock" className="h-4 w-4 text-fg-muted" /> {coinId} — chu kì đầu tư
      </h2>
      <p className="mt-1 text-sm text-fg-muted">
        {cycles.length} chu kì
        {cycles.some((c) => c.endAt) && (
          <>
            {' '}· đã chốt <Pnl value={closedPnl} />
          </>
        )}
      </p>
      {cycles.length === 0 ? (
        <p className="mt-4 text-sm text-fg-muted">Chưa có giao dịch.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <tr>
                <th className="px-3 py-2">Thời gian</th>
                <th className="px-3 py-2">Giá mua TB</th>
                <th className="px-3 py-2">Giá bán TB</th>
                <th className="px-3 py-2">Vốn</th>
                <th className="px-3 py-2 text-right">P/L</th>
              </tr>
            </thead>
            <tbody>
              {cycles.map((c) => (
                <tr key={c.startAt} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-xs">
                    <div>{formatDateTime(c.startAt)}</div>
                    <div className="text-fg-muted">→ {c.endAt ? formatDateTime(c.endAt) : <span className="font-semibold text-accent-text">đang giữ</span>}</div>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {formatPrice(c.avgBuyPrice)}
                    <div className="text-xs text-fg-muted">{formatAmount(c.totalBuyAmount)}</div>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {c.avgSellPrice != null ? formatPrice(c.avgSellPrice) : '—'}
                    {c.totalSellAmount > 0 && <div className="text-xs text-fg-muted">{formatAmount(c.totalSellAmount)}</div>}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{formatUsd(c.investedUsdt)}</td>
                  <td className="px-3 py-2 text-right">{c.pnl != null ? <Pnl value={c.pnl} /> : <span className="text-fg-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
