"use client";

import type { DtOverview } from "@pkb/contracts";
import { useState } from "react";
import {
  ago,
  dtApi,
  type OrderFilter,
  useDtMutation,
  useDtOverview,
  vnTime,
} from "@/features/daytrading/api";
import { OrderHistory } from "@/features/daytrading/components/OrderHistory";
import { SignalsTab } from "@/features/daytrading/components/SignalsTab";
import { SettingsDialog } from "@/features/daytrading/components/SettingsDialog";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, EmptyState, Loading, PageHeader } from "@/shared/ui/kit";
import { Button, cx, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";

/**
 * Finance → Day Trading, two tabs: Signals (the limit buys the Day Trader agent in studio-hq found a setup for,
 * graded on real prices) and Order history (real exchange orders, open or closed; empty until exchange keys,
 * phase 3). Both lists are keyset-paged. Watchlist, lessons and the agent token live in the Settings dialog.
 */

/** Green when the agent called within 15 minutes (it checks every 5 while the Mac is on). */
function AgentStatus({ seen }: { seen: string | null }) {
  const fresh = !!seen && Date.now() - Date.parse(seen) < 15 * 60_000;
  return (
    <span
      className="flex items-center gap-1.5 text-xs text-fg-muted"
      title={seen ? `Last seen ${ago(seen)}` : "Never connected"}
    >
      <span
        className={cx(
          "h-2 w-2 rounded-full",
          fresh ? "bg-success-text" : seen ? "bg-warning-text" : "bg-fg-subtle",
        )}
      />
      {fresh ? "Agent online" : seen ? "Agent offline" : "Agent not connected"}
    </span>
  );
}

/** The last "analyse now" request, while it runs or for a day after it failed. */
function RequestLine({ o }: { o: DtOverview }) {
  const r = o.lastRequest;
  if (!r) return null;
  if (r.status === "pending")
    return (
      <span className="text-xs text-fg-muted">
        Asked {vnTime(r.createdAt)}: waiting for the agent…
      </span>
    );
  if (r.status === "claimed")
    return (
      <span className="text-xs text-fg-muted">The agent is analysing…</span>
    );
  if (
    r.status === "failed" &&
    Date.now() - Date.parse(r.createdAt) < 24 * 3_600_000
  ) {
    return (
      <span
        className="min-w-0 break-words text-xs text-danger-text"
        title={r.message ?? undefined}
      >
        Last request failed: {r.message}
      </span>
    );
  }
  return null;
}

function AskDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [note, setNote] = useState("");
  const request = useDtMutation(dtApi.request);
  return (
    <Dialog open={open} onClose={onClose}>
      <form
        className="space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          request.mutate(note, {
            onSuccess: () => {
              setNote("");
              onClose();
              toast(
                "Sent: the agent picks it up within 5 minutes while the Mac is on",
              );
            },
            onError: (err) => toast(errorMessage(err), "error"),
          });
        }}
      >
        <h2 className="text-base font-semibold">
          Ask the agent to analyse now
        </h2>
        <p className="text-[13px] text-fg-muted">
          Its new orders replace today&apos;s.
        </p>
        <Textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder="Note for the agent (optional), e.g. look again at LINK"
        />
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

type Tab = "signals" | "orders";

export default function DayTradingPage() {
  const q = useDtOverview();
  const [tab, setTab] = useState<Tab>("signals");
  const [filter, setFilter] = useState<OrderFilter>("open");
  const [dialog, setDialog] = useState<"ask" | "settings" | "overview" | null>(
    null,
  );
  const o = q.data;
  const run = o?.latestRun;
  const asking =
    o?.lastRequest?.status === "pending" ||
    o?.lastRequest?.status === "claimed";
  const attention = !!o && (o.pendingProposals > 0 || o.watchlist.length === 0);
  const tabs: [Tab, string][] = [
    ["signals", "Signals"],
    ["orders", "Order history"],
  ];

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
              <Button
                onClick={() => setDialog("settings")}
                className="relative"
              >
                <Icon name="settings" /> Settings
                {attention && (
                  <span
                    className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-danger-text"
                    aria-label="Needs attention"
                  />
                )}
              </Button>
              <Button
                variant="primary"
                onClick={() => setDialog("ask")}
                disabled={asking || !o.watchlist.length}
              >
                {asking ? "Agent asked…" : "Ask agent"}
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
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line">
            <div className="flex gap-1" role="tablist">
              {tabs.map(([k, label]) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={tab === k}
                  onClick={() => setTab(k)}
                  className={cx(
                    "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm",
                    tab === k
                      ? "border-accent font-medium text-fg"
                      : "border-transparent text-fg-muted hover:text-fg",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="hidden flex-1 sm:block" />
            {tab === "signals" && (
              <div className="flex min-w-0 flex-wrap items-center gap-3 pb-1.5">
                <RequestLine o={o} />
                {run?.overview && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDialog("overview")}
                  >
                    <Icon name="note" /> Market overview
                  </Button>
                )}
              </div>
            )}
          </div>

          {tab === "signals" ? (
            <SignalsTab
              empty={
                <EmptyState
                  icon="chart"
                  title="No signals yet"
                  description={
                    o.watchlist.length
                      ? "The agent hands in signals every morning; or ask it now."
                      : "Add coins in Settings, then connect the agent there."
                  }
                  action={
                    !o.watchlist.length && (
                      <Button onClick={() => setDialog("settings")}>
                        Open settings
                      </Button>
                    )
                  }
                />
              }
            />
          ) : (
            <OrderHistory filter={filter} onFilter={setFilter} />
          )}
        </div>
      )}

      {o && (
        <>
          <SettingsDialog
            open={dialog === "settings"}
            onClose={() => setDialog(null)}
            watchlist={o.watchlist}
            pendingLessons={o.pendingProposals}
          />
          <AskDialog open={dialog === "ask"} onClose={() => setDialog(null)} />
          <Dialog
            open={dialog === "overview" && !!run?.overview}
            onClose={() => setDialog(null)}
          >
            <div className="space-y-2 p-5">
              <h2 className="pr-8 text-base font-semibold">
                Market overview · {run?.date}
              </h2>
              <p className="text-xs text-fg-subtle">{run?.model}</p>
              <p className="whitespace-pre-line text-sm leading-relaxed">
                {run?.overview}
              </p>
            </div>
          </Dialog>
        </>
      )}
    </div>
  );
}
