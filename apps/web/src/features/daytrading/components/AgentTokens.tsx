import type { AgentTokenCreated } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Button, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { ago, dtApi, useAgentTokens, useDtMutation } from "../api";

const onError = (e: unknown) => toast(errorMessage(e), "error");

/** Tokens the Day Trader agent (studio-hq) calls the Agent API with: read + write, shown once. */
export function AgentTokens() {
  const tokens = useAgentTokens();
  const create = useDtMutation(dtApi.createToken);
  const revoke = useDtMutation(dtApi.revokeToken);
  const [name, setName] = useState("studio-hq");
  const [created, setCreated] = useState<AgentTokenCreated | null>(null);
  const live = (tokens.data ?? []).filter((t) => !t.revokedAt);

  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            {
              name: name.trim(),
              scopes: ["daytrading:read", "daytrading:write"],
            },
            { onSuccess: setCreated, onError },
          );
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          aria-label="Token name"
          className="flex-1"
        />
        <Button variant="primary" disabled={!name.trim() || create.isPending}>
          Create token
        </Button>
      </form>
      {created && (
        <div className="rounded-lg border border-warning-text/30 bg-subtle p-3 text-sm">
          <p className="font-medium">
            Copy it now: it is not shown again. Put it in studio-hq&apos;s
            .env.local as KB_AGENT_TOKEN.
          </p>
          <code className="mt-2 block break-all text-xs">{created.token}</code>
          <Button
            size="sm"
            className="mt-2"
            onClick={() =>
              void navigator.clipboard.writeText(created.token).then(
                () => toast("Copied"),
                () => toast("Copy failed", "error"),
              )
            }
          >
            Copy
          </Button>
        </div>
      )}
      {live.length > 0 && (
        <div className="divide-y divide-line rounded-lg border border-line text-sm">
          {live.map((t) => (
            <div key={t.id} className="flex items-center gap-2 px-4 py-2">
              <span className="font-medium">{t.name}</span>
              <code className="text-xs text-fg-muted">{t.prefix}…</code>
              <span className="text-xs text-fg-subtle">
                {t.lastUsedAt ? `used ${ago(t.lastUsedAt)}` : "never used"}
              </span>
              <span className="flex-1" />
              <Button
                size="sm"
                variant="danger"
                disabled={revoke.isPending}
                onClick={() =>
                  revoke.mutate(t.id, {
                    onSuccess: () => toast("Revoked"),
                    onError,
                  })
                }
              >
                Revoke
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
