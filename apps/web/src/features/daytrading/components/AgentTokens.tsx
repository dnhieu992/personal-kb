import type { AgentTokenCreated } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Button, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { ago, dtApi, useAgentTokens, useDtMutation } from "../api";

const onError = (e: unknown) => toast(errorMessage(e), "error");

/** studio-hq-kb.env: the file studio-hq's worker loads at start (KB_URL = this app, KB_AGENT_TOKEN = the new token). */
function downloadEnv(token: string) {
  const text = [
    "# personal-kb Agent API for the studio-hq Day Trader. Keep it private; revoke the token in Day Trading → Setup if it leaks.",
    `KB_URL=${window.location.origin}`,
    `KB_AGENT_TOKEN=${token}`,
    "",
  ].join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "studio-hq-kb.env";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Tokens the Day Trader agent (studio-hq) calls the Agent API with, shown once: read + write signals, and (if ticked)
 * trade: place and close real orders when you ask it to, within the same size caps.
 */
export function AgentTokens() {
  const tokens = useAgentTokens();
  const create = useDtMutation(dtApi.createToken);
  const revoke = useDtMutation(dtApi.revokeToken);
  const [name, setName] = useState("studio-hq");
  const [trade, setTrade] = useState(false);
  const [created, setCreated] = useState<AgentTokenCreated | null>(null);
  const live = (tokens.data ?? []).filter((t) => !t.revokedAt);

  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            {
              name: name.trim(),
              scopes: trade
                ? ["daytrading:read", "daytrading:write", "daytrading:trade"]
                : ["daytrading:read", "daytrading:write"],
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
          className="min-w-0 flex-1"
        />
        <label className="flex items-center gap-1.5 text-sm text-fg-muted">
          <input
            type="checkbox"
            checked={trade}
            onChange={(e) => setTrade(e.target.checked)}
          />
          Can place orders
        </label>
        <Button variant="primary" disabled={!name.trim() || create.isPending}>
          Create token
        </Button>
      </form>
      {created && (
        <div className="rounded-lg border border-warning-text/30 bg-subtle p-3 text-sm">
          <p className="font-medium">
            Copy or download it now: it is not shown again. Put the downloaded
            studio-hq-kb.env in the studio-hq folder (or the token in its
            .env.local as KB_AGENT_TOKEN) and restart studio-hq.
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
          <Button
            size="sm"
            className="ml-2 mt-2"
            onClick={() => downloadEnv(created.token)}
          >
            Download for studio-hq
          </Button>
        </div>
      )}
      {live.length > 0 && (
        <div className="divide-y divide-line rounded-lg border border-line text-sm">
          {live.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center gap-2 px-4 py-2"
            >
              <span className="font-medium">{t.name}</span>
              <code className="text-xs text-fg-muted">{t.prefix}…</code>
              {t.scopes.includes("daytrading:trade") && (
                <span className="chip tone-amber">trade</span>
              )}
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
