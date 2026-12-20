import { useEffect, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, cx, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  dtApi,
  useDtExchange,
  useDtMutation,
  useDtSetup,
  useDtWatchlist,
  usdt,
} from "../api";
import { AgentTokens } from "./AgentTokens";
import {
  fromDraft,
  LEVELS,
  onError,
  RowInputs,
  Section,
  toDraft,
  ZERO,
  type Draft,
} from "./setup-parts";
import { Coins } from "./CoinsSetup";
import { LimitBuys } from "./LimitBuys";
import { RISK } from "./SignalDialogs";

function Exchange() {
  const q = useDtExchange();
  const s = q.data;
  if (q.isLoading) return <Loading />;
  if (!s)
    return (
      <Alert>Could not load the exchange status: {errorMessage(q.error)}</Alert>
    );
  return (
    <Section title="Exchange">
      {!s.configured ? (
        <p className="text-sm text-fg-muted">
          Not connected. Put <code>BINGX_API_KEY</code> and{" "}
          <code>BINGX_API_SECRET</code> (spot trading only, no withdrawals,
          IP-restricted to the server) in the server&apos;s api.env and restart
          the API; for BingX&apos;s simulated trading add{" "}
          <code>BINGX_TRADE_URL=https://open-api-vst.bingx.com</code>. Binance
          works the same way with the <code>BINANCE_</code> keys; set only one
          exchange.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="flex items-center gap-1.5">
            <span
              className={cx(
                "h-2 w-2 rounded-full",
                s.ok ? "bg-success-text" : "bg-danger-text",
              )}
            />
            {s.ok ? "Connected" : "Error"} ·{" "}
            {s.exchange === "bingx" ? "BingX" : "Binance"}{" "}
            {s.testnet ? "testnet" : "live"}
          </span>
          <span>
            USDT free <b className="tabular-nums">{usdt(s.usdtFree)}</b>
          </span>
          <span>
            locked <span className="tabular-nums">{usdt(s.usdtLocked)}</span>
          </span>
          <span>
            in orders here{" "}
            <span className="tabular-nums">{usdt(s.openUsdt)}</span>
          </span>
          {s.error && (
            <span className="w-full break-words text-xs text-danger-text">
              {s.error}
            </span>
          )}
        </div>
      )}
    </Section>
  );
}

function GlobalSizes() {
  const q = useDtSetup();
  const putGlobal = useDtMutation(dtApi.putGlobal);
  const [g, setG] = useState<Draft>(toDraft(ZERO));
  const [max, setMax] = useState("0");
  useEffect(() => {
    if (!q.data) return;
    setG(toDraft(q.data.global.row));
    setMax(String(q.data.global.maxOpenUsdt));
  }, [q.data]);
  if (q.isLoading) return <Loading />;
  if (!q.data)
    return (
      <Alert>Could not load the size setup: {errorMessage(q.error)}</Alert>
    );
  const gRow = fromDraft(g);
  const maxN = Number(max);
  const head = (
    <>
      {LEVELS.map((k) => (
        <span
          key={k}
          className="text-right text-2xs font-semibold uppercase tracking-wider text-fg-subtle"
        >
          {RISK[k].label}
        </span>
      ))}
    </>
  );

  return (
    <>
      <Section
        title="Order size · global"
        hint="The most USDT one order may use, by the signal's risk level; 0 turns that level off. Applies to every order: yours, the agent's and manual setups."
      >
        <div className="grid grid-cols-4 gap-2">
          {head}
          <RowInputs draft={g} onChange={setG} label="Global" />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm">
            <span className="text-fg-muted">
              Most USDT in open orders, all coins
            </span>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={max}
              onChange={(e) => setMax(e.target.value)}
              className="w-40 text-right tabular-nums"
            />
            {maxN === 0 && gRow && LEVELS.some((k) => gRow[k] > 0) && (
              <span className="block text-xs text-danger-text">
                0 blocks every order: set the total USDT you allow in open
                orders.
              </span>
            )}
          </label>
          <Button
            variant="primary"
            disabled={
              !gRow || !Number.isFinite(maxN) || maxN < 0 || putGlobal.isPending
            }
            onClick={() =>
              gRow &&
              putGlobal.mutate(
                { row: gRow, maxOpenUsdt: maxN },
                { onSuccess: () => toast("Saved"), onError },
              )
            }
          >
            Save
          </Button>
        </div>
      </Section>
    </>
  );
}

/** Limit buys for the coins of the list: the watchlist and the coins with their own sizes. */
function Limits() {
  const wq = useDtWatchlist();
  const sq = useDtSetup();
  const symbols = [
    ...new Set([
      ...(wq.data ?? []).map((w) => w.symbol),
      ...(sq.data?.coins ?? []).map((c) => c.symbol),
    ]),
  ].sort();
  return <LimitBuys symbols={symbols} />;
}

/**
 * The exchange connection, limit buys placed by hand, the global order sizes, the watchlist with each coin's
 * settings, and the agent's tokens.
 */
export function SetupTab() {
  return (
    <div className="space-y-4">
      <Exchange />
      <Limits />
      <GlobalSizes />
      <Coins />
      <Section
        title="Agent tokens"
        hint="The Day Trader agent in studio-hq calls the Agent API with one: download it for studio-hq when you create it."
      >
        <AgentTokens />
      </Section>
    </div>
  );
}
