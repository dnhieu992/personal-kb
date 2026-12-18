import type { DtMetrics } from '@pkb/contracts';
import { cx } from '@/shared/ui/primitives';
import { formatR, pct } from '../api';

const rClass = (v: number) => (v > 0 ? 'text-success-text' : v < 0 ? 'text-danger-text' : 'text-fg');

/** Headline trading metrics in R. */
export function MetricsRow({ m }: { m: DtMetrics }) {
  const cells: [string, React.ReactNode, string?][] = [
    ['Plans', m.plans],
    ['Filled', `${m.filled} (${pct(m.fillRate)})`],
    ['Win rate', m.filled ? pct(m.winRate) : '—'],
    ['Expectancy', m.filled ? formatR(m.expectancyR) : '—', m.filled ? rClass(m.expectancyR) : undefined],
    ['Total', formatR(m.totalR), rClass(m.totalR)],
    ['Max losing streak', m.maxLosingStreak],
    ['Max drawdown', `${m.maxDrawdownR.toFixed(2)}R`],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
      {cells.map(([label, value, cls]) => (
        <div key={label} className="card p-3">
          <p className="text-2xs font-semibold uppercase tracking-wider text-fg-subtle">{label}</p>
          <p className={cx('mt-1 text-lg font-semibold tabular-nums', cls)}>{value}</p>
        </div>
      ))}
    </div>
  );
}

/** One metrics row per group (coin, setup…). */
export function MetricsTable({ title, groups }: { title: string; groups: Record<string, DtMetrics> }) {
  const rows = Object.entries(groups).filter(([, m]) => m.plans > 0);
  if (!rows.length) return null;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
          <tr>
            <th className="px-4 py-2">{title}</th>
            <th className="px-4 py-2 text-right">Plans</th>
            <th className="px-4 py-2 text-right">Filled</th>
            <th className="px-4 py-2 text-right">Win</th>
            <th className="px-4 py-2 text-right">Expectancy</th>
            <th className="px-4 py-2 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, m]) => (
            <tr key={k} className="border-b border-line last:border-0">
              <td className="px-4 py-2 font-medium">{k}</td>
              <td className="px-4 py-2 text-right tabular-nums">{m.plans}</td>
              <td className="px-4 py-2 text-right tabular-nums">{m.filled}</td>
              <td className="px-4 py-2 text-right tabular-nums">{m.filled ? pct(m.winRate) : '—'}</td>
              <td className={cx('px-4 py-2 text-right tabular-nums', rClass(m.expectancyR))}>{m.filled ? formatR(m.expectancyR) : '—'}</td>
              <td className={cx('px-4 py-2 text-right tabular-nums', rClass(m.totalR))}>{formatR(m.totalR)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
