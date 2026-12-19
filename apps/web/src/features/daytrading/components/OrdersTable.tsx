import type { DtPlan } from '@pkb/contracts';
import { useState } from 'react';
import { Dialog } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icons';
import { cx } from '@/shared/ui/primitives';
import { formatPx, formatR, vnTime } from '../api';

const RISK: Record<string, { label: string; tone: string }> = {
  safe: { label: 'Safe', tone: 'tone-green' },
  medium: { label: 'Medium', tone: 'tone-sky' },
  risk: { label: 'Risk', tone: 'tone-orange' },
  high_risk: { label: 'High risk', tone: 'tone-red' },
};

const CONFIDENCE: Record<number, { label: string; tone: string }> = {
  1: { label: 'Low', tone: 'tone-orange' },
  2: { label: 'Medium', tone: 'tone-sky' },
  3: { label: 'High', tone: 'tone-green' },
};

const STATUS: Record<string, { label: string; tone: string }> = {
  open: { label: 'Open', tone: 'tone-sky' },
  tp: { label: 'TP hit', tone: 'tone-green' },
  sl: { label: 'SL hit', tone: 'tone-red' },
  expired: { label: 'Expired', tone: 'tone-amber' },
  not_filled: { label: 'Not filled', tone: 'tone-gray' },
  rejected: { label: 'Rejected', tone: 'tone-gray' },
};

const REJECTED: Record<string, string> = {
  invalid: 'The plan broke the rules (SL < entry < TP, entry near the price)',
  no_data: 'No price data from Binance',
  no_setup: 'No setup',
};

const statusOf = (p: DtPlan) => (p.verdict !== 'long' ? 'rejected' : (p.outcome ?? 'open'));
const coin = (s: string) => s.replace(/USDT$/, '');

function Chip({ map, k }: { map: Record<string, { label: string; tone: string }>; k: string | number | null | undefined }) {
  const v = k == null ? undefined : map[k];
  if (!v) return <span className="text-fg-subtle">—</span>;
  return <span className={cx('chip whitespace-nowrap', v.tone)}>{v.label}</span>;
}

function NoteDialog({ plan, onClose }: { plan: DtPlan; onClose: () => void }) {
  const st = statusOf(plan);
  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-3 p-5">
        <div className="flex items-center gap-2 pr-8">
          <h2 className="text-base font-semibold">{coin(plan.symbol)}</h2>
          <Chip map={RISK} k={plan.risk} />
          <Chip map={STATUS} k={st} />
        </div>
        {st === 'rejected' && <p className="text-[13px] text-warning-text">{REJECTED[plan.reason] ?? plan.reason}</p>}
        <p className="whitespace-pre-line text-sm leading-relaxed">{plan.rationale || 'No note.'}</p>
        <p className="text-xs text-fg-subtle">
          Valid {vnTime(plan.validFrom)} → {vnTime(plan.validTo)} (Vietnam time)
          {plan.exitPrice != null && ` · exit ${formatPx(plan.exitPrice)}`}
        </p>
      </div>
    </Dialog>
  );
}

/** One day's orders: a row per coin; the agent's note opens in a dialog. */
export function OrdersTable({ plans }: { plans: DtPlan[] }) {
  const [note, setNote] = useState<DtPlan | null>(null);
  const rows = [...plans].sort((a, b) => Number(a.verdict !== 'long') - Number(b.verdict !== 'long'));
  const th = 'px-4 py-2.5';
  const num = 'px-4 py-3 text-right tabular-nums';
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
          <tr>
            <th className={th}>Coin</th>
            <th className={th}>Risk</th>
            <th className={cx(th, 'text-right')}>Limit buy</th>
            <th className={cx(th, 'text-right')}>Take profit</th>
            <th className={cx(th, 'text-right')}>Stop loss</th>
            <th className={cx(th, 'text-right')}>R:R</th>
            <th className={th}>Confidence</th>
            <th className={th}>Status</th>
            <th className={cx(th, 'w-12')}>
              <span className="sr-only">Note</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const long = p.verdict === 'long';
            return (
              <tr key={p.id} className={cx('border-b border-line last:border-0', !long && 'text-fg-muted')}>
                <td className="px-4 py-3 font-semibold">{coin(p.symbol)}</td>
                <td className="px-4 py-3">
                  <Chip map={RISK} k={p.risk} />
                </td>
                <td className={cx(num, 'font-medium')}>{formatPx(p.entry)}</td>
                <td className={cx(num, long && 'text-success-text')}>{formatPx(p.tp)}</td>
                <td className={cx(num, long && 'text-danger-text')}>{formatPx(p.sl)}</td>
                <td className={num}>{p.rr?.toFixed(2) ?? '—'}</td>
                <td className="px-4 py-3">{long ? <Chip map={CONFIDENCE} k={p.indicators.confidence} /> : <span className="text-fg-subtle">—</span>}</td>
                <td className="whitespace-nowrap px-4 py-3">
                  <Chip map={STATUS} k={statusOf(p)} />
                  {p.rMultiple !== null && <span className="ml-2 text-xs tabular-nums">{formatR(p.rMultiple)}</span>}
                </td>
                <td className="px-2 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => setNote(p)}
                    className="rounded p-1.5 text-fg-subtle hover:bg-muted hover:text-fg"
                    aria-label={`Note for ${coin(p.symbol)}`}
                    title="Note"
                  >
                    <Icon name="note" className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {note && <NoteDialog plan={note} onClose={() => setNote(null)} />}
    </div>
  );
}
