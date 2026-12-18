'use client';

import { CreditTopupInput } from '@pkb/contracts';
import { useState } from 'react';
import { creditApi, formatCost, useCreditMutation, useCreditSummary } from '@/features/ai-credit/api';
import { errorMessage } from '@/shared/http';
import { Alert, EmptyState, Loading, PageHeader, ProgressBar, Section, StatCard } from '@/shared/ui/kit';
import { Button, cx, Input } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';

/**
 * AI credit: what the API-key calls (Day Trading reviews…) have cost against the credit you recorded.
 * Calls on the server's claude.ai login are not billed and are not counted here.
 */

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const tokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

function TopupForm() {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const add = useCreditMutation(creditApi.addTopup);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = CreditTopupInput.safeParse({ amountUsd: Number(amount), note: note.trim() || null });
    if (!parsed.success) return toast('Enter an amount in USD greater than 0.', 'error');
    add.mutate(parsed.data, {
      onSuccess: () => {
        setAmount('');
        setNote('');
        toast('Top-up recorded');
      },
      onError: (err) => toast(errorMessage(err), 'error'),
    });
  };
  return (
    <form onSubmit={submit} className="card flex flex-wrap items-end gap-3 p-4">
      <div>
        <label className="label" htmlFor="amt">
          Amount (USD)
        </label>
        <Input id="amt" inputMode="decimal" placeholder="50" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-32" />
      </div>
      <div className="min-w-[200px] flex-1">
        <label className="label" htmlFor="note">
          Note
        </label>
        <Input id="note" placeholder="Max plan monthly credit, Dec 2026" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      </div>
      <Button variant="primary" disabled={add.isPending}>
        Record top-up
      </Button>
      <p className="hint w-full">
        Record what you added on the Claude Console (or the API credit you claimed with your Max plan). The app cannot read your Console balance; it counts spending from its own calls.
      </p>
    </form>
  );
}

export default function AiCreditPage() {
  const q = useCreditSummary();
  const remove = useCreditMutation(creditApi.removeTopup);
  const s = q.data;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="AI credit" description="Spending of the Anthropic API key, priced per call from the token usage the API returns." />
      {q.isLoading ? (
        <Loading />
      ) : q.error || !s ? (
        <Alert>Could not load the AI credit summary: {errorMessage(q.error)}</Alert>
      ) : (
        <div className="space-y-8">
          {!s.apiKeyConfigured && (
            <Alert tone="warning" title="No API key on the server">
              Add <code>ANTHROPIC_API_KEY</code> to the API environment on the server and restart the API container. Until then Day Trading runs on its rules alone.
            </Alert>
          )}
          {s.remainingUsd !== null && s.remainingUsd <= 0 && (
            <Alert title="Credit used up">AI calls are paused. Record a new top-up once you have added credit.</Alert>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Remaining"
              icon="wallet"
              tone={s.remainingUsd === null ? 'default' : s.remainingUsd <= 0 ? 'danger' : s.remainingUsd < s.creditedUsd * 0.2 ? 'warning' : 'success'}
              value={s.remainingUsd === null ? '—' : formatCost(s.remainingUsd)}
              hint={s.remainingUsd === null ? 'Record a top-up to track a balance' : `of ${formatCost(s.creditedUsd)} recorded`}
            />
            <StatCard label="Today" icon="clock" value={formatCost(s.todayUsd)} hint={`Spent overall ${formatCost(s.spentUsd)}`} />
            <StatCard label="Last 7 days" icon="chart" value={formatCost(s.last7Usd)} hint={`Last 30 days ${formatCost(s.last30Usd)}`} />
            <StatCard label="Monthly estimate" icon="target" value={formatCost(s.monthlyEstimateUsd)} hint="Last 7 days ÷ 7 × 30" />
          </div>
          {s.remainingUsd !== null && s.creditedUsd > 0 && <ProgressBar value={s.spentUsd / s.creditedUsd} />}

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="By module">
              <Breakdown rows={s.byModule.map((r) => ({ label: r.module, costUsd: r.costUsd, calls: r.calls }))} />
            </Section>
            <Section title="By model">
              <Breakdown rows={s.byModel.map((r) => ({ label: r.model, costUsd: r.costUsd, calls: r.calls }))} />
            </Section>
          </div>

          <Section title="Top-ups" description="The credit you have added. The balance is these minus every API call's cost.">
            <TopupForm />
            {s.topups.length > 0 && (
              <div className="card divide-y divide-line">
                {s.topups.map((t) => (
                  <div key={t.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="w-24 font-semibold tabular-nums">{formatCost(t.amountUsd)}</span>
                    <span className="min-w-0 flex-1 truncate text-fg-muted">{t.note ?? '—'}</span>
                    <span className="text-xs text-fg-subtle">{when(t.createdAt)}</span>
                    <Button
                      size="sm"
                      variant="danger"
                      aria-label="Delete top-up"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(t.id, { onError: (err) => toast(errorMessage(err), 'error') })}
                    >
                      Delete
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Recent calls" description={`Prices from the Anthropic pricing page, checked ${s.pricesCheckedOn}. Web search adds $10 per 1,000 searches.`}>
            {s.recent.length === 0 ? (
              <EmptyState icon="sparkles" title="No API calls yet" description="Day Trading reviews show up here once the API key is set." />
            ) : (
              <div className="card overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
                    <tr>
                      <th className="px-4 py-2.5">When</th>
                      <th className="px-4 py-2.5">Module</th>
                      <th className="px-4 py-2.5">Model</th>
                      <th className="px-4 py-2.5 text-right">In / out tokens</th>
                      <th className="px-4 py-2.5 text-right">Cache read</th>
                      <th className="px-4 py-2.5 text-right">Searches</th>
                      <th className="px-4 py-2.5 text-right">Time</th>
                      <th className="px-4 py-2.5 text-right">Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.recent.map((c) => (
                      <tr key={c.id} className="border-b border-line last:border-0">
                        <td className="whitespace-nowrap px-4 py-2.5 text-fg-muted">{when(c.createdAt)}</td>
                        <td className="px-4 py-2.5">
                          {c.module} <span className="text-xs text-fg-subtle">{c.purpose}</span>
                          {c.status === 'error' && (
                            <span className="chip tone-red ml-2" title={c.error ?? ''}>
                              error
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-fg-muted">{c.model}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {tokens(c.inputTokens + c.cacheWriteTokens)} / {tokens(c.outputTokens)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{tokens(c.cacheReadTokens)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{c.webSearchRequests}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{(c.durationMs / 1000).toFixed(0)}s</td>
                        <td className="px-4 py-2.5 text-right font-medium tabular-nums">{formatCost(c.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}

function Breakdown({ rows }: { rows: { label: string; costUsd: number; calls: number }[] }) {
  if (!rows.length) return <p className="text-[13px] text-fg-muted">Nothing spent yet.</p>;
  const max = Math.max(...rows.map((r) => r.costUsd), 1e-9);
  return (
    <div className="card divide-y divide-line">
      {rows.map((r) => (
        <div key={r.label} className="px-4 py-2.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{r.label}</span>
            <span className={cx('tabular-nums font-medium')}>
              {formatCost(r.costUsd)} <span className="text-xs font-normal text-fg-subtle">· {r.calls} calls</span>
            </span>
          </div>
          <ProgressBar value={r.costUsd / max} className="mt-1.5" />
        </div>
      ))}
    </div>
  );
}
