'use client';

import type { DtOverview } from '@pkb/contracts';
import { useState } from 'react';
import { ago, dtApi, useDtMutation, useDtOverview, vnTime } from '@/features/daytrading/api';
import { AgentTab } from '@/features/daytrading/components/AgentTab';
import { JournalTab } from '@/features/daytrading/components/JournalTab';
import { LessonsTab, NotebookTab } from '@/features/daytrading/components/NotebookTabs';
import { PlanTable } from '@/features/daytrading/components/PlanTable';
import { WatchlistTab } from '@/features/daytrading/components/WatchlistTab';
import { errorMessage } from '@/shared/http';
import { Alert, EmptyState, Loading, PageHeader } from '@/shared/ui/kit';
import { Button, cx, Input } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';

/**
 * Finance → Day Trading: this page manages; the Day Trader agent in studio-hq reads the market and hands in a daily
 * plan of limit buys (with a risk level each) through the Agent API. Every plan is graded on what the market did.
 * Nothing here places an order.
 */

type Tab = 'today' | 'watchlist' | 'journal' | 'lessons' | 'notebook' | 'agent';

const REQUEST_LABEL: Record<string, string> = { pending: 'waiting for the agent', claimed: 'the agent is analysing', done: 'done', failed: 'failed' };

/** Green when the agent called within 15 minutes (it checks every 5 while the Mac is on). */
function AgentStatus({ seen }: { seen: string | null }) {
  if (!seen) return <span className="chip tone-gray">Agent never connected</span>;
  const fresh = Date.now() - Date.parse(seen) < 15 * 60_000;
  return <span className={cx('chip', fresh ? 'tone-green' : 'tone-amber')}>{fresh ? 'Agent online' : 'Agent offline'} · last seen {ago(seen)}</span>;
}

function RequestStatus({ o }: { o: DtOverview }) {
  const r = o.lastRequest;
  if (!r) return null;
  const open = r.status === 'pending' || r.status === 'claimed';
  if (!open && Date.now() - Date.parse(r.createdAt) > 24 * 3_600_000) return null;
  return (
    <span className={cx('chip', open ? 'tone-sky' : r.status === 'done' ? 'tone-green' : 'tone-red')} title={r.message ?? undefined}>
      Analyse request {vnTime(r.createdAt)}: {REQUEST_LABEL[r.status]}
      {r.message && !open ? ` · ${r.message}` : ''}
    </span>
  );
}

export default function DayTradingPage() {
  const q = useDtOverview();
  const [tab, setTab] = useState<Tab>('today');
  const [note, setNote] = useState('');
  const request = useDtMutation(dtApi.request);
  const o = q.data;
  const open = o?.lastRequest && (o.lastRequest.status === 'pending' || o.lastRequest.status === 'claimed');

  const tabs: [Tab, string][] = [
    ['today', 'Today'],
    ['watchlist', `Watchlist${o ? ` (${o.watchlist.length})` : ''}`],
    ['journal', 'Journal'],
    ['lessons', `Lessons${o?.pendingProposals ? ` (${o.pendingProposals})` : ''}`],
    ['notebook', 'Notebook'],
    ['agent', 'Agent'],
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            Day Trading <span className="chip tone-amber">Dry run · not financial advice</span>
          </span>
        }
        description="The Day Trader agent (studio-hq) reads the raw prices every morning and hands in one limit buy per coin with a risk level; this page keeps the watchlist, the plans, their grades and the agent's notebook. No exchange keys, no orders."
        actions={
          o && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                request.mutate(note, {
                  onSuccess: () => {
                    setNote('');
                    toast('Sent: the agent picks it up within 5 minutes while the Mac is on');
                  },
                  onError: (err) => toast(errorMessage(err), 'error'),
                });
              }}
            >
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note for the agent (optional)" aria-label="Note for the agent" className="w-56" />
              <Button type="submit" variant="primary" disabled={!!open || request.isPending}>
                {open ? 'Agent asked…' : 'Ask agent to analyse'}
              </Button>
            </form>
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
            <AgentStatus seen={o.agentSeenAt} />
            <RequestStatus o={o} />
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
                    {o.plans[0] ? `Plan valid ${vnTime(o.plans[0].validFrom)} → ${vnTime(o.plans[0].validTo)} (Vietnam time)` : o.latestRun.date} · {o.latestRun.model ?? 'indicator rules'}
                  </p>
                  {o.latestRun.overview && <p className="mt-2 text-sm">{o.latestRun.overview}</p>}
                  {o.latestRun.error && <p className="mt-2 text-xs text-warning-text">{o.latestRun.error}</p>}
                </div>
                <PlanTable plans={o.plans} />
              </div>
            ) : (
              <EmptyState
                icon="chart"
                title="No plan yet"
                description={o.watchlist.length ? 'The agent hands in a plan every morning; ask it now with the button above.' : 'Add coins on the Watchlist tab, then connect the agent on the Agent tab.'}
                action={!o.watchlist.length && <Button onClick={() => setTab('watchlist')}>Open watchlist</Button>}
              />
            ))}
          {tab === 'watchlist' && <WatchlistTab items={o.watchlist} />}
          {tab === 'journal' && <JournalTab />}
          {tab === 'lessons' && <LessonsTab />}
          {tab === 'notebook' && <NotebookTab />}
          {tab === 'agent' && <AgentTab />}
        </div>
      )}
    </div>
  );
}
