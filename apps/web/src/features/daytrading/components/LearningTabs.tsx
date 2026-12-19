import type { DtMetrics, DtOverview, DtParams, DtProposal } from '@pkb/contracts';
import { useEffect, useState } from 'react';
import { errorMessage } from '@/shared/http';
import { Alert, EmptyState, Loading, Section } from '@/shared/ui/kit';
import { Button, Select, Textarea } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';
import { dtApi, formatR, pct, useDtBacktests, useDtMemory, useDtMutation, useDtParams, useDtProposals } from '../api';
import { MetricsRow, MetricsTable } from './Metrics';

const onError = (e: unknown) => toast(errorMessage(e), 'error');

// ---- backtest ----

export function BacktestTab({ busy }: { busy: boolean }) {
  const [days, setDays] = useState(180);
  const q = useDtBacktests(busy);
  const start = useDtMutation(dtApi.backtest);
  const latest = q.data?.[0];
  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label" htmlFor="days">
            History
          </label>
          <Select id="days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[90, 180, 365].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </Select>
        </div>
        <Button variant="primary" disabled={busy || start.isPending} onClick={() => start.mutate(days, { onSuccess: () => toast('Backtest started'), onError })}>
          {busy ? 'Backtest running…' : 'Run backtest'}
        </Button>
        <p className="hint w-full">
          Replays the active rules day by day on Binance history (15-minute candles for grading), then tries a small grid of parameters on the first 70% and checks the best on the last 30%. A change is proposed only if it also wins
          on that unseen 30% with at least 30 filled trades. No AI cost. It tests the indicator rules only: Claude's own plans cannot be replayed honestly (Claude knows past prices), so they are judged by the Journal as days go by.
        </p>
      </div>
      {q.isLoading ? (
        <Loading />
      ) : !latest ? (
        <EmptyState icon="chart" title="No backtest yet" />
      ) : latest.status === 'failed' ? (
        <Alert title="The last backtest failed">{latest.error}</Alert>
      ) : latest.status !== 'done' ? (
        <Loading label="Downloading history and replaying…" />
      ) : (
        <div className="space-y-4">
          <p className="text-[13px] text-fg-muted">
            {latest.days} days · params v{latest.paramsVersion} · {latest.symbols.join(', ')} · finished {latest.finishedAt?.slice(0, 16).replace('T', ' ')}
            {latest.proposalId ? ' · a parameter change was proposed (see Proposals)' : ' · no change proposed'}
          </p>
          {latest.overall && <MetricsRow m={latest.overall} />}
          <div className="grid gap-4 lg:grid-cols-2">
            {latest.bySymbol && <MetricsTable title="Coin" groups={latest.bySymbol} />}
            {latest.bySetup && <MetricsTable title="Setup" groups={latest.bySetup} />}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- proposals ----

function ValidationCompare({ metrics }: { metrics: unknown }) {
  const m = metrics as { current?: { validation: DtMetrics }; best?: { validation: DtMetrics } } | null;
  if (!m?.current || !m.best) return null;
  const row = (label: string, x: DtMetrics) => (
    <span>
      {label}: {formatR(x.expectancyR)}/trade · win {pct(x.winRate)} · {x.filled} filled
    </span>
  );
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-fg-muted">
      {row('Now (last 30%)', m.current.validation)}
      {row('Proposed', m.best.validation)}
    </p>
  );
}

const KIND: Record<string, string> = { params: 'Parameters', disable_setup: 'Switch off a setup', lesson: 'Lesson for the notebook' };

export function ProposalsTab({ overview }: { overview: DtOverview }) {
  const q = useDtProposals();
  const approve = useDtMutation(dtApi.approve);
  const reject = useDtMutation(dtApi.reject);
  const lessons = useDtMutation(dtApi.lessons);
  const pending = (q.data ?? []).filter((p) => p.status === 'pending');
  const decided = (q.data ?? []).filter((p) => p.status !== 'pending').slice(0, 20);
  const review = overview.lastReview;

  const card = (p: DtProposal) => (
    <div key={p.id} className="card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip tone-violet">{KIND[p.kind]}</span>
        <span className="text-xs text-fg-subtle">
          {p.createdAt.slice(0, 10)} · against params v{p.baseVersion}
        </span>
        {p.status !== 'pending' && <span className={`chip ${p.status === 'approved' ? 'tone-green' : 'tone-gray'}`}>{p.status}</span>}
      </div>
      <p className="mt-2 text-sm">{p.summary}</p>
      {p.kind === 'params' && <ValidationCompare metrics={p.metrics} />}
      {p.status === 'pending' && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="primary" disabled={approve.isPending} onClick={() => approve.mutate(p.id, { onSuccess: () => toast('Approved'), onError })}>
            Approve
          </Button>
          <Button size="sm" variant="ghost" disabled={reject.isPending} onClick={() => reject.mutate(p.id, { onError })}>
            Reject
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Ask Claude for lessons</p>
          <p className="text-xs text-fg-muted">
            Claude reads the journal and proposes notebook lessons or switching a setup off for a coin, each backed by at least 20 filled trades. Uses the API credit.
            {review && ` Last: ${review.status}${review.message ? ` — ${review.message}` : ''}.`}
          </p>
        </div>
        <Button disabled={!overview.apiKeyConfigured || overview.busy.review || lessons.isPending} onClick={() => lessons.mutate(undefined, { onError })}>
          {overview.busy.review ? 'Claude is reading…' : 'Ask Claude'}
        </Button>
      </div>
      {q.isLoading ? <Loading /> : pending.length ? <div className="space-y-3">{pending.map(card)}</div> : <EmptyState icon="check" title="Nothing to review" description="Proposals come from backtests and from Claude's lessons. Nothing changes until you approve." />}
      {decided.length > 0 && (
        <Section title="Decided">
          <div className="space-y-3">{decided.map(card)}</div>
        </Section>
      )}
    </div>
  );
}

// ---- memory + params ----

const PARAM_LABELS: [keyof DtParams, string][] = [
  ['minQuoteVolume', 'Min 24h volume (USDT)'],
  ['minAtrPct', 'Min ATR % (1h)'],
  ['maxAtrPct', 'Max ATR % (1h)'],
  ['rsiMin', 'RSI min (pullback)'],
  ['rsiMax', 'RSI max (pullback)'],
  ['slMinAtr', 'SL min distance (ATR)'],
  ['slMaxAtr', 'SL max distance (ATR)'],
  ['minRR', 'Min R:R after fees'],
  ['fallbackRR', 'Target R:R without resistance'],
  ['feePct', 'Fee % per side'],
];

export function MemoryTab() {
  const mem = useDtMemory();
  const params = useDtParams();
  const save = useDtMutation(dtApi.saveMemory);
  const restore = useDtMutation(dtApi.restore);
  const [body, setBody] = useState('');
  useEffect(() => setBody(mem.data?.body ?? ''), [mem.data?.body]);
  const active = params.data?.find((p) => p.active);

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <Section title="Notebook" description="Lessons Claude reads before each review. Approved lessons are appended; you can edit freely.">
        <Textarea rows={14} value={body} onChange={(e) => setBody(e.target.value)} placeholder="- Lessons go here" />
        <div className="flex items-center gap-3">
          <Button variant="primary" disabled={save.isPending || body === (mem.data?.body ?? '')} onClick={() => save.mutate(body, { onSuccess: () => toast('Saved'), onError })}>
            Save
          </Button>
          {mem.data?.updatedAt && <span className="text-xs text-fg-subtle">updated {mem.data.updatedAt.slice(0, 16).replace('T', ' ')}</span>}
        </div>
      </Section>
      <Section title="Rule parameters" description="Changed only by approving a proposal or restoring an older version.">
        {active && (
          <div className="card divide-y divide-line text-sm">
            {PARAM_LABELS.map(([k, label]) => (
              <div key={k} className="flex justify-between px-4 py-2">
                <span className="text-fg-muted">{label}</span>
                <span className="tabular-nums">{String(active.params[k])}</span>
              </div>
            ))}
            <div className="flex justify-between px-4 py-2">
              <span className="text-fg-muted">Setups</span>
              <span>{Object.entries(active.params.setups).filter(([, on]) => on).map(([s]) => s).join(', ') || 'none'}</span>
            </div>
            {Object.keys(active.params.disabled).length > 0 && (
              <div className="flex justify-between px-4 py-2">
                <span className="text-fg-muted">Switched off</span>
                <span>{Object.entries(active.params.disabled).map(([s, setups]) => `${s}: ${setups.join(', ')}`).join(' · ')}</span>
              </div>
            )}
          </div>
        )}
        <div className="card divide-y divide-line text-sm">
          {(params.data ?? []).map((v) => (
            <div key={v.version} className="flex items-center gap-3 px-4 py-2">
              <span className="w-10 font-medium">v{v.version}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">
                {v.source} · {v.createdAt.slice(0, 10)}
              </span>
              {v.active ? (
                <span className="chip tone-green">active</span>
              ) : (
                <Button size="sm" variant="ghost" disabled={restore.isPending} onClick={() => restore.mutate(v.version, { onSuccess: () => toast(`Restored v${v.version}`), onError })}>
                  Restore
                </Button>
              )}
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
