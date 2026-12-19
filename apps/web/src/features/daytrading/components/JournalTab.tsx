import { errorMessage } from '@/shared/http';
import { Alert, EmptyState, Loading, Section } from '@/shared/ui/kit';
import { useDtJournal, useDtRuns } from '../api';
import { MetricsRow, MetricsTable } from './Metrics';
import { RISK_LABEL } from './PlanTable';
import { PlanTable } from './PlanTable';

export function JournalTab() {
  const q = useDtJournal();
  const runs = useDtRuns();
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <Alert>Could not load the journal: {errorMessage(q.error)}</Alert>;
  const j = q.data;
  return (
    <div className="space-y-8">
      {j.overall.plans === 0 ? (
        <EmptyState icon="book" title="No graded plans yet" description="A plan is graded on 1-minute candles within an hour after its 24 hours are over." />
      ) : (
        <>
          <MetricsRow m={j.overall} />
          <div className="grid gap-4 lg:grid-cols-2">
            <MetricsTable title="Coin" groups={j.bySymbol} />
            <MetricsTable title="Setup" groups={j.bySetup} />
            <MetricsTable title="Risk level" groups={Object.fromEntries(Object.entries(j.byRisk ?? {}).map(([k, v]) => [RISK_LABEL[k] ?? k, v]))} />
            <MetricsTable title="Confidence" groups={j.byConfidence} />
          </div>
          <p className="text-xs text-fg-muted">
            Every plan is graded, whatever its risk level, so you can see which levels are worth taking. R is net of the 0.1% fee each way. Setups other than &quot;Agent plan&quot; are from the old indicator rules.
          </p>
          <Section title="Recent graded plans">
            <PlanTable plans={j.recent} showDate />
          </Section>
        </>
      )}
      <Section title="Runs">
        {runs.data?.length ? (
          <div className="card divide-y divide-line">
            {runs.data.map((r) => (
              <div key={r.id} className="flex flex-wrap items-baseline gap-3 px-4 py-2.5 text-sm">
                <span className="w-24 font-medium">{r.date}</span>
                <span className={`chip ${r.status === 'done' ? 'tone-green' : r.status === 'failed' ? 'tone-red' : 'tone-sky'}`}>{r.status}</span>
                <span className="text-xs text-fg-muted">{r.model ?? 'indicator rules'}</span>
                {r.error && <span className="w-full truncate text-xs text-danger-text">{r.error}</span>}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-fg-muted">No runs yet.</p>
        )}
      </Section>
    </div>
  );
}
