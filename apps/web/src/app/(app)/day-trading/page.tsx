"use client";

import { useState } from "react";
import {
  ago,
  type OrderFilter,
  useDtExchange,
  useDtOverview,
} from "@/features/daytrading/api";
import { AgentTokens } from "@/features/daytrading/components/AgentTokens";
import { AnalyzeTab } from "@/features/daytrading/components/analyze/AnalyzeTab";
import { OrderHistory } from "@/features/daytrading/components/OrderHistory";
import { SetupTab } from "@/features/daytrading/components/SetupTab";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, Loading, PageHeader } from "@/shared/ui/kit";
import { Button, cx } from "@/shared/ui/primitives";

/**
 * Finance → Day Trading (v3, docs/v2/day-trading-v3.md): follows the real orders on the exchange, keeps your own
 * analyses, and holds the coins and their size setup.
 * Tabs: Order history (opens first), Analyze (what you wrote about the market, with screenshots), Setup (the coins, the
 * buys waiting to fill, the switch for Claude trading a coin on its own). The agent's tokens open from the header. What
 * the agent in studio-hq sends (signals, decisions, its notebook) and reads (journal, style) stays on the Agent API.
 */

/** Green when the agent called within 26 hours (it scans every morning and follows its setups hourly). */
function AgentStatus({ seen }: { seen: string | null }) {
  const fresh = !!seen && Date.now() - Date.parse(seen) < 26 * 3_600_000;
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
      {seen ? `Agent ${ago(seen)}` : "Agent not connected"}
    </span>
  );
}

function ExchangeChip() {
  const q = useDtExchange();
  const s = q.data;
  if (!s) return null;
  if (!s.configured) return <span className="chip tone-gray">No exchange</span>;
  if (!s.ok)
    return (
      <span className="chip tone-red" title={s.error ?? undefined}>
        Exchange error
      </span>
    );
  const name = s.exchange === "bingx" ? "BingX" : "Binance";
  return s.testnet ? (
    <span className="chip tone-amber">{name} · Testnet</span>
  ) : (
    <span className="chip tone-green">{name} · Live</span>
  );
}

type Tab = "orders" | "analyze" | "setup";
const TABS: [Tab, string][] = [
  ["orders", "Order history"],
  ["analyze", "Analyze"],
  ["setup", "Setup"],
];

export default function DayTradingPage() {
  const q = useDtOverview();
  const [tab, setTab] = useState<Tab>("orders");
  const [filter, setFilter] = useState<OrderFilter>("open");
  const [dialog, setDialog] = useState<"tokens" | null>(null);
  const o = q.data;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            Day Trading <ExchangeChip />
          </span>
        }
        actions={
          o && (
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <AgentStatus seen={o.agentSeenAt} />
              <Button onClick={() => setDialog("tokens")}>
                <Icon name="lock" /> Agent tokens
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
            <div className="flex gap-1 overflow-x-auto" role="tablist">
              {TABS.map(([k, label]) => (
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
          </div>

          {tab === "orders" ? (
            <OrderHistory filter={filter} onFilter={setFilter} />
          ) : tab === "analyze" ? (
            <AnalyzeTab />
          ) : (
            <SetupTab />
          )}
        </div>
      )}

      <Dialog open={dialog === "tokens"} onClose={() => setDialog(null)}>
        <div className="space-y-3 p-5">
          <div className="pr-8">
            <h2 className="text-base font-semibold">Agent tokens</h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              The Swing Trader agent in studio-hq calls the Agent API with one:
              download it for studio-hq when you create it.
            </p>
          </div>
          <AgentTokens />
        </div>
      </Dialog>
    </div>
  );
}
