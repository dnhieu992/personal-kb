import type { DtProposal } from '@pkb/contracts';
import { useEffect, useState } from 'react';
import { errorMessage } from '@/shared/http';
import { EmptyState, Loading, Section } from '@/shared/ui/kit';
import { Button, Textarea } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';
import { dtApi, useDtMemory, useDtMutation, useDtProposals } from '../api';

const onError = (e: unknown) => toast(errorMessage(e), 'error');

const KIND: Record<string, string> = { lesson: 'Lesson', params: 'Parameters (old rules)', disable_setup: 'Switch off a setup (old rules)' };

/** Lessons the agent suggests from the journal; each waits for you before it goes into the notebook. */
export function LessonsTab() {
  const q = useDtProposals();
  const approve = useDtMutation(dtApi.approve);
  const reject = useDtMutation(dtApi.reject);
  const pending = (q.data ?? []).filter((p) => p.status === 'pending');
  const decided = (q.data ?? []).filter((p) => p.status !== 'pending').slice(0, 20);

  const card = (p: DtProposal) => (
    <div key={p.id} className="card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip tone-violet">{KIND[p.kind] ?? p.kind}</span>
        <span className="text-xs text-fg-subtle">{p.createdAt.slice(0, 10)}</span>
        {p.status !== 'pending' && <span className={`chip ${p.status === 'approved' ? 'tone-green' : 'tone-gray'}`}>{p.status}</span>}
      </div>
      <p className="mt-2 text-sm">{p.summary}</p>
      {p.evidence && <p className="mt-1 text-xs text-fg-muted">Evidence: {p.evidence}</p>}
      {p.status === 'pending' && (
        <div className="mt-3 flex gap-2">
          {p.kind === 'lesson' && (
            <Button size="sm" variant="primary" disabled={approve.isPending} onClick={() => approve.mutate(p.id, { onSuccess: () => toast('Added to the notebook'), onError })}>
              Approve
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={reject.isPending} onClick={() => reject.mutate(p.id, { onError })}>
            Reject
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {q.isLoading ? (
        <Loading />
      ) : pending.length ? (
        <div className="space-y-3">{pending.map(card)}</div>
      ) : (
        <EmptyState icon="check" title="Nothing to review" description="The agent studies the journal every week and suggests lessons here. Nothing goes into the notebook until you approve." />
      )}
      {decided.length > 0 && (
        <Section title="Decided">
          <div className="space-y-3">{decided.map(card)}</div>
        </Section>
      )}
    </div>
  );
}

/** The notebook the agent reads before every plan. */
export function NotebookTab() {
  const mem = useDtMemory();
  const save = useDtMutation(dtApi.saveMemory);
  const [body, setBody] = useState('');
  useEffect(() => setBody(mem.data?.body ?? ''), [mem.data?.body]);
  return (
    <Section title="Notebook" description="The agent reads this before every plan. Approved lessons are appended; edit freely.">
      <Textarea rows={16} value={body} onChange={(e) => setBody(e.target.value)} placeholder="- Lessons go here" />
      <div className="flex items-center gap-3">
        <Button variant="primary" disabled={save.isPending || body === (mem.data?.body ?? '')} onClick={() => save.mutate(body, { onSuccess: () => toast('Saved'), onError })}>
          Save
        </Button>
        {mem.data?.updatedAt && <span className="text-xs text-fg-subtle">updated {mem.data.updatedAt.slice(0, 16).replace('T', ' ')}</span>}
      </div>
    </Section>
  );
}
