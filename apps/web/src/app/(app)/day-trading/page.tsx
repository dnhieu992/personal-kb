'use client';

import { API_MODELS, type ApiModel, type DtPlanner } from '@pkb/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { formatCost } from '@/features/ai-credit/api';
import { dtApi, useDtMutation, useDtOverview } from '@/features/daytrading/api';
import { JournalTab } from '@/features/daytrading/components/JournalTab';
import { BacktestTab, MemoryTab, ProposalsTab } from '@/features/daytrading/components/LearningTabs';
import { PlanTable } from '@/features/daytrading/components/PlanTable';
import { WatchlistTab } from '@/features/daytrading/components/WatchlistTab';
import { errorMessage } from '@/shared/http';
import { Alert, EmptyState, Loading, PageHeader } from '@/shared/ui/kit';
import { Button, cx, Select } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';

/**
 * Finance → Day Trading: a daily dry-run plan of limit buys for the watchlist, made by Claude from raw
 * prices (or by the indicator rules), graded on what the market did. Nothing here places an order.
 */

type Tab = 'today' | 'watchlist' | 'journal' | 'backtest' | 'proposals' | 'memory';
const MODEL_LABEL: Record<ApiModel, string> = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5' };

const VN = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** "19/12 10:24 → 20/12 10:24 (Vietnam time)" */
function validity(from?: string, to?: string): string | null {
  if (!from || !to) return null;
  return `${VN.format(new Date(from))} → ${VN.format(new Date(to))} (Vietnam time)`;
}

export default function DayTradingPage() {
  const q = useDtOverview();
  const [tab, setTab] = useState<Tab>('today');
  const run = useDtMutation(dtApi.run);
  const setModel = useDtMutation(dtApi.setModel);
  const setPlanner = useDtMutation(dtApi.setPlanner);
  const o = q.data;

  const tabs: [Tab, string][] = [
    ['today', 'Today'],
    ['watchlist', `Watchlist${o ? ` (${o.watchlist.length})` : ''}`],
    ['journal', 'Journal'],
    ['backtest', 'Backtest'],
    ['proposals', `Proposals${o?.pendingProposals ? ` (${o.pendingProposals})` : ''}`],
    ['memory', 'Notebook & params'],
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            Day Trading <span className="chip tone-amber">Dry run · not financial advice</span>
          </span>
        }
        description="A daily plan of limit buys for your watchlist: Claude reads the raw prices itself and sets entry, take profit and stop loss; every plan is graded on what the market actually did. No exchange keys, no orders."
        actions={
          o && (
            <>
              <Select value={o.planner} onChange={(e) => setPlanner.mutate(e.target.value as DtPlanner, { onError: (err) => toast(errorMessage(err), 'error') })} aria-label="Who makes the plan">
                <option value="claude">Planner: Claude</option>
                <option value="rules">Planner: indicator rules</option>
              </Select>
              <Select value={o.model} onChange={(e) => setModel.mutate(e.target.value as ApiModel, { onError: (err) => toast(errorMessage(err), 'error') })} aria-label="Claude model">
                {API_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {MODEL_LABEL[m]}
                  </option>
                ))}
              </Select>
              <Button
                variant="primary"
                disabled={o.busy.analyze || run.isPending}
                onClick={() => run.mutate(undefined, { onSuccess: () => toast('Analysis started'), onError: (err) => toast(errorMessage(err), 'error') })}
              >
                {o.busy.analyze ? 'Analyzing…' : 'Run analysis'}
              </Button>
            </>
          )
        }
      />

      {q.isLoading ? (
        <Loading />
      ) : q.error || !o ? (
        <Alert>Could not load Day Trading: {errorMessage(q.error)}</Alert>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 text-xs">
            <span className={cx('chip', o.apiKeyConfigured ? 'tone-green' : 'tone-orange')}>
              {o.apiKeyConfigured ? 'API key set' : o.planner === 'claude' ? 'No API key: Claude cannot plan yet' : 'No API key: rules only'}
            </span>
            <span className="chip tone-gray">{o.cronEnabled ? 'Daily run on (07:05)' : 'Daily run off: manual'}</span>
            <span className="chip tone-gray">Params v{o.activeParams.version}</span>
            <Link href="/ai-credit" className="chip tone-accent hover:opacity-80">
              AI credit →
            </Link>
          </div>

          <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
            {tabs.map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cx(
                  '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm',
                  tab === k ? 'border-accent font-medium text-fg' : 'border-transparent text-fg-muted hover:text-fg',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'today' &&
            (o.latestRun ? (
              <div className="space-y-4">
                <div className="card p-4">
                  <p className="text-[13px] text-fg-muted">
                    Plan valid {validity(o.plans[0]?.validFrom, o.plans[0]?.validTo) ?? o.latestRun.date} ·{' '}
                    {o.plans.some((p) => p.setup === 'claude') ? 'made by Claude' : `rules, params v${o.latestRun.paramsVersion}`} ·{' '}
                    {o.latestRun.model ? `${o.latestRun.model}, ${formatCost(o.latestRun.costUsd)}` : 'no Claude call'}
                  </p>
                  {o.latestRun.overview && <p className="mt-2 text-sm">{o.latestRun.overview}</p>}
                  {o.latestRun.error && <p className="mt-2 text-xs text-warning-text">{o.latestRun.error}</p>}
                </div>
                <PlanTable plans={o.plans} />
              </div>
            ) : (
              <EmptyState
                icon="chart"
                title="No analysis yet"
                description={o.watchlist.length ? 'Run the analysis to get today’s plan.' : 'Add coins on the Watchlist tab, then run the analysis.'}
                action={!o.watchlist.length && <Button onClick={() => setTab('watchlist')}>Open watchlist</Button>}
              />
            ))}
          {tab === 'watchlist' && <WatchlistTab items={o.watchlist} />}
          {tab === 'journal' && <JournalTab />}
          {tab === 'backtest' && <BacktestTab busy={o.busy.backtest} />}
          {tab === 'proposals' && <ProposalsTab overview={o} />}
          {tab === 'memory' && <MemoryTab />}
        </div>
      )}
    </div>
  );
}
