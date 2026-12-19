import type { DtPlan } from '@pkb/contracts';
import { cx } from '@/shared/ui/primitives';
import { formatPx, formatR } from '../api';

const OUTCOME: Record<string, { label: string; tone: string }> = {
  tp: { label: 'TP hit', tone: 'tone-green' },
  sl: { label: 'SL hit', tone: 'tone-red' },
  expired: { label: 'Expired', tone: 'tone-amber' },
  not_filled: { label: 'Not filled', tone: 'tone-gray' },
};

const REASON: Record<string, string> = {
  btc_downtrend: 'BTC down',
  trend: 'No uptrend',
  liquidity: 'Low volume',
  volatility: 'Volatility',
  no_setup: 'No setup',
  rr: 'R:R too low',
  disabled: 'Setup off',
  no_data: 'No data',
  invalid: 'Invalid plan',
};

export const RISK_LABEL: Record<string, string> = { safe: 'Safe', medium: 'Medium', risk: 'Risk', high_risk: 'High risk' };
const RISK_TONE: Record<string, string> = { safe: 'tone-green', medium: 'tone-sky', risk: 'tone-orange', high_risk: 'tone-red' };

export function RiskChip({ risk }: { risk: string | null }) {
  if (!risk) return <span className="text-fg-subtle">—</span>;
  return <span className={cx('chip whitespace-nowrap', RISK_TONE[risk] ?? 'tone-gray')}>{RISK_LABEL[risk] ?? risk}</span>;
}

const CONFIDENCE: Record<number, { label: string; tone: string }> = {
  1: { label: 'Low confidence', tone: 'tone-orange' },
  2: { label: 'Medium confidence', tone: 'tone-sky' },
  3: { label: 'High confidence', tone: 'tone-green' },
};

const SETUP: Record<string, string> = { pullback: 'Pullback', breakout_retest: 'Breakout retest', daily_limit: 'Daily limit', claude: 'Claude plan' };

export function OutcomeChip({ plan }: { plan: DtPlan }) {
  if (plan.verdict !== 'long') return null;
  if (!plan.outcome) return <span className="chip tone-sky">Open</span>;
  const o = OUTCOME[plan.outcome];
  return <span className={cx('chip', o.tone)}>{o.label}</span>;
}

/** A run's plans: limit buys first (with Claude's call), then the coins left out and why. */
export function PlanTable({ plans, showDate }: { plans: DtPlan[]; showDate?: boolean }) {
  const longs = plans.filter((p) => p.verdict === 'long');
  const others = plans.filter((p) => p.verdict !== 'long');
  return (
    <div className="space-y-4">
      {longs.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <tr>
                {showDate && <th className="px-4 py-2.5">Day</th>}
                <th className="px-4 py-2.5">Coin</th>
                <th className="px-4 py-2.5">Setup</th>
                <th className="px-4 py-2.5">Risk</th>
                <th className="px-4 py-2.5 text-right">Limit buy</th>
                <th className="px-4 py-2.5 text-right">Take profit</th>
                <th className="px-4 py-2.5 text-right">Stop loss</th>
                <th className="px-4 py-2.5 text-right">R:R</th>
                <th className="px-4 py-2.5">Claude</th>
                <th className="px-4 py-2.5">Result</th>
              </tr>
            </thead>
            <tbody>
              {longs.map((p) => (
                <tr key={p.id} className={cx('border-b border-line align-top last:border-0', p.claudeDecision === 'skip' && 'opacity-60')}>
                  {showDate && <td className="whitespace-nowrap px-4 py-3 text-fg-muted">{p.validFrom.slice(0, 10)}</td>}
                  <td className="px-4 py-3">
                    <p className="font-semibold">{p.symbol.replace(/USDT$/, '')}</p>
                    <p className="mt-1 max-w-md text-xs text-fg-muted">{p.rationale}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-fg-muted">
                    {p.setup === 'claude' ? (
                      <span className="chip tone-accent">{SETUP.claude}</span>
                    ) : p.setup === 'daily_limit' ? (
                      <>
                        <span className="chip tone-amber">{SETUP.daily_limit}</span>
                        {REASON[p.reason] && <p className="mt-1 text-2xs text-fg-subtle">Waived: {REASON[p.reason]}</p>}
                      </>
                    ) : (
                      (SETUP[p.setup ?? ''] ?? p.setup)
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <RiskChip risk={p.risk} />
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatPx(p.entry)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-success-text">{formatPx(p.tp)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-danger-text">{formatPx(p.sl)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.rr?.toFixed(2) ?? '—'}</td>
                  <td className="px-4 py-3">
                    {p.claudeDecision === 'keep' && <span className="chip tone-green">Keep</span>}
                    {p.claudeDecision === 'skip' && <span className="chip tone-orange">Skip</span>}
                    {p.claudeDecision === null && p.setup === 'claude' && CONFIDENCE[p.indicators.confidence] && (
                      <span className={cx('chip whitespace-nowrap', CONFIDENCE[p.indicators.confidence].tone)}>{CONFIDENCE[p.indicators.confidence].label}</span>
                    )}
                    {p.claudeDecision === null && p.setup !== 'claude' && <span className="chip tone-gray">Rules only</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <OutcomeChip plan={p} />
                    {p.rMultiple !== null && <span className="ml-2 text-xs tabular-nums">{formatR(p.rMultiple)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {others.length > 0 && (
        <div className="card divide-y divide-line">
          {others.map((p) => (
            <div key={p.id} className="flex items-baseline gap-3 px-4 py-2.5 text-sm">
              <span className="w-20 shrink-0 font-medium">{p.symbol.replace(/USDT$/, '')}</span>
              <span className="chip tone-gray shrink-0">{REASON[p.reason] ?? p.reason}</span>
              <span className="min-w-0 text-xs text-fg-muted">{p.rationale}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
