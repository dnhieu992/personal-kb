'use client';

import type { DtOverview } from '@pkb/contracts';
import { useState } from 'react';
import { ago, dtApi, useDtMutation, useDtOverview, useDtRunPlans, useDtRuns, vnTime } from '@/features/daytrading/api';
import { OrdersTable } from '@/features/daytrading/components/OrdersTable';
import { SettingsDialog } from '@/features/daytrading/components/SettingsDialog';
import { errorMessage } from '@/shared/http';
import { Dialog } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icons';
import { Alert, EmptyState, Loading, PageHeader } from '@/shared/ui/kit';
import { Button, cx, Select, Textarea } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';

/**
 * Finance → Day Trading: the orders the Day Trader agent (studio-hq) hands in every morning, one limit buy per coin,
 * graded on what the market did. Dry run: nothing is sent to an exchange. Watchlist, lessons and the agent token live
 * in the Settings dialog.
 */

/** Green when the agent called within 15 minutes (it checks every 5 while the Mac is on). */
function AgentStatus({ seen }: { seen: string | null }) {
  const fresh = !!seen && Date.now() - Date.parse(seen) < 15 * 60_000;
  return (
    <span className="flex items-center gap-1.5 text-xs text-fg-muted" title={seen ? `Last seen ${ago(seen)}` : 'Never connected'}>
      <span className={cx('h-2 w-2 rounded-full', fresh ? 'bg-success-text' : seen ? 'bg-warning-text' : 'bg-fg-subtle')} />
      {fresh ? 'Agent online' : seen ? 'Agent offline' : 'Agent not connected'}
    </span>
  );
}

/** The last "analyse now" request, while it runs or for a day after it failed. */
function RequestLine({ o }: { o: DtOverview }) {
  const r = o.lastRequest;
  if (!r) return null;
  if (r.status === 'pending') return <span className="text-xs text-fg-muted">Asked {vnTime(r.createdAt)}: waiting for the agent…</span>;
  if (r.status === 'claimed') return <span className="text-xs text-fg-muted">The agent is analysing…</span>;
  if (r.status === 'failed' && Date.now() - Date.parse(r.createdAt) < 24 * 3_600_000) {
    return <span className="min-w-0 break-words text-xs text-danger-text" title={r.message ?? undefined}>Last request failed: {r.message}</span>;
  }
  return null;
}

function AskDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [note, setNote] = useState('');
  const request = useDtMutation(dtApi.request);
  return (
    <Dialog open={open} onClose={onClose}>
      <form
        className="space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          request.mutate(note, {
            onSuccess: () => {
              setNote('');
              onClose();
              toast('Sent: the agent picks it up within 5 minutes while the Mac is on');
            },
            onError: (err) => toast(errorMessage(err), 'error'),
          });
        }}
      >
        <h2 className="text-base font-semibold">Ask the agent to analyse now</h2>
        <p className="text-[13px] text-fg-muted">Its new orders replace today&apos;s.</p>
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note for the agent (optional), e.g. look again at LINK" />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={request.isPending}>
            Send
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export default function DayTradingPage() {
  const q = useDtOverview();
  const runs = useDtRuns();
  const [dialog, setDialog] = useState<'ask' | 'settings' | 'overview' | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const o = q.data;

  const days = (runs.data ?? []).filter((r) => r.status === 'done');
  const runId = picked ?? o?.latestRun?.id ?? null;
  const isLatest = !!o?.latestRun && runId === o.latestRun.id;
  const other = useDtRunPlans(isLatest ? null : runId);
  const run = isLatest ? o?.latestRun : days.find((r) => r.id === runId);
  const plans = isLatest ? o?.plans : other.data;
  const asking = o?.lastRequest?.status === 'pending' || o?.lastRequest?.status === 'claimed';
  const attention = !!o && (o.pendingProposals > 0 || o.watchlist.length === 0);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            Day Trading <span className="chip tone-amber">Dry run</span>
          </span>
        }
        actions={
          o && (
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <AgentStatus seen={o.agentSeenAt} />
              <Button onClick={() => setDialog('settings')} className="relative">
                <Icon name="settings" /> Settings
                {attention && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-danger-text" aria-label="Needs attention" />}
              </Button>
              <Button variant="primary" onClick={() => setDialog('ask')} disabled={asking || !o.watchlist.length}>
                {asking ? 'Agent asked…' : 'Ask agent'}
              </Button>
            </div>
          )
        }
      />

      {q.isLoading ? (
        <Loading />
      ) : q.error || !o ? (
        <Alert>Could not load Day Trading: {errorMessage(q.error)}</Alert>
      ) : (
        <div className="space-y-4">
          {run ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Select value={runId ?? ''} onChange={(e) => setPicked(e.target.value)} aria-label="Day" className="w-auto">
                  {(days.length ? days : [run]).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.date}
                    </option>
                  ))}
                </Select>
                {run.overview && (
                  <Button variant="ghost" size="sm" onClick={() => setDialog('overview')}>
                    <Icon name="note" /> Market overview
                  </Button>
                )}
                <span className="hidden flex-1 sm:block" />
                <RequestLine o={o} />
              </div>
              {plans ? <OrdersTable plans={plans} /> : <Loading />}
            </>
          ) : (
            <EmptyState
              icon="chart"
              title="No orders yet"
              description={o.watchlist.length ? 'The agent hands in orders every morning; or ask it now.' : 'Add coins in Settings, then connect the agent there.'}
              action={!o.watchlist.length && <Button onClick={() => setDialog('settings')}>Open settings</Button>}
            />
          )}
        </div>
      )}

      {o && (
        <>
          <SettingsDialog open={dialog === 'settings'} onClose={() => setDialog(null)} watchlist={o.watchlist} pendingLessons={o.pendingProposals} />
          <AskDialog open={dialog === 'ask'} onClose={() => setDialog(null)} />
          <Dialog open={dialog === 'overview' && !!run?.overview} onClose={() => setDialog(null)}>
            <div className="space-y-2 p-5">
              <h2 className="pr-8 text-base font-semibold">Market overview · {run?.date}</h2>
              <p className="text-xs text-fg-subtle">{run?.model}</p>
              <p className="whitespace-pre-line text-sm leading-relaxed">{run?.overview}</p>
            </div>
          </Dialog>
        </>
      )}
    </div>
  );
}
