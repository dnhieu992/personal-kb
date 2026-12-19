import { AGENT_SCOPES, type AgentScope, type AgentTokenCreated } from '@pkb/contracts';
import { useState } from 'react';
import { errorMessage } from '@/shared/http';
import { Alert, Loading, Section } from '@/shared/ui/kit';
import { Button, Input } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';
import { ago, dtApi, useAgentCalls, useAgentTokens, useDtMutation, vnTime } from '../api';

const onError = (e: unknown) => toast(errorMessage(e), 'error');

const SCOPE_LABEL: Record<AgentScope, string> = {
  'daytrading:read': 'read (context)',
  'daytrading:write': 'write (plans, requests, lessons)',
  'daytrading:trade': 'trade (orders, later)',
};

/** Tokens for the Day Trader agent (studio-hq) and the log of what it called. */
export function AgentTab() {
  const tokens = useAgentTokens();
  const calls = useAgentCalls();
  const create = useDtMutation(dtApi.createToken);
  const revoke = useDtMutation(dtApi.revokeToken);
  const [name, setName] = useState('studio-hq');
  const [scopes, setScopes] = useState<AgentScope[]>(['daytrading:read', 'daytrading:write']);
  const [created, setCreated] = useState<AgentTokenCreated | null>(null);

  const toggle = (s: AgentScope) => setScopes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <Section title="Agent tokens" description="The Day Trader agent in studio-hq calls /api/agent/daytrading/* with one of these. A token is shown once; put it in studio-hq's .env.local as KB_AGENT_TOKEN.">
        <div className="card space-y-3 p-4">
          <div>
            <label className="label" htmlFor="token-name">
              Name
            </label>
            <Input id="token-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </div>
          <div className="space-y-1 text-sm">
            {AGENT_SCOPES.map((s) => (
              <label key={s} className="flex items-center gap-2">
                <input type="checkbox" checked={scopes.includes(s)} onChange={() => toggle(s)} disabled={s === 'daytrading:trade'} />
                <span>{SCOPE_LABEL[s]}</span>
              </label>
            ))}
          </div>
          <Button
            variant="primary"
            disabled={!name.trim() || !scopes.length || create.isPending}
            onClick={() => create.mutate({ name: name.trim(), scopes }, { onSuccess: (t) => setCreated(t), onError })}
          >
            Create token
          </Button>
          {created && (
            <Alert title="Copy it now: it is not shown again">
              <code className="block break-all text-xs">{created.token}</code>
              <Button
                size="sm"
                className="mt-2"
                onClick={() => void navigator.clipboard.writeText(created.token).then(() => toast('Copied'), () => toast('Copy failed', 'error'))}
              >
                Copy
              </Button>
            </Alert>
          )}
        </div>
        {tokens.isLoading ? (
          <Loading />
        ) : (
          <div className="card divide-y divide-line text-sm">
            {(tokens.data ?? []).map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                <span className="font-medium">{t.name}</span>
                <code className="text-xs text-fg-muted">{t.prefix}…</code>
                <span className="text-xs text-fg-subtle">{t.scopes.map((s) => s.split(':')[1]).join(', ')}</span>
                <span className="text-xs text-fg-subtle">{t.lastUsedAt ? `used ${ago(t.lastUsedAt)}` : 'never used'}</span>
                <span className="flex-1" />
                {t.revokedAt ? (
                  <span className="chip tone-gray">revoked</span>
                ) : (
                  <Button size="sm" variant="ghost" disabled={revoke.isPending} onClick={() => revoke.mutate(t.id, { onSuccess: () => toast('Revoked'), onError })}>
                    Revoke
                  </Button>
                )}
              </div>
            ))}
            {!tokens.data?.length && <p className="px-4 py-3 text-[13px] text-fg-muted">No token yet.</p>}
          </div>
        )}
      </Section>
      <Section title="Agent calls" description="Every call the agent made, newest first.">
        <div className="card divide-y divide-line text-sm">
          {(calls.data ?? []).map((c) => (
            <div key={c.id} className="flex items-baseline gap-3 px-4 py-2">
              <span className="w-24 shrink-0 text-xs tabular-nums text-fg-subtle">{vnTime(c.at)}</span>
              <span className={`chip shrink-0 ${c.status < 300 ? 'tone-green' : c.status < 500 ? 'tone-orange' : 'tone-red'}`}>{c.status}</span>
              <span className="min-w-0 truncate text-xs">
                {c.method} {c.route.replace('/api/agent/daytrading', '')}
              </span>
              <span className="ml-auto shrink-0 text-xs text-fg-subtle">{c.tokenName}</span>
            </div>
          ))}
          {!calls.data?.length && <p className="px-4 py-3 text-[13px] text-fg-muted">No calls yet.</p>}
        </div>
      </Section>
    </div>
  );
}
