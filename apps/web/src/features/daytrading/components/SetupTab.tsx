import type { DtSizeRow } from "@pkb/contracts";
import { useEffect, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, cx, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  coin,
  dtApi,
  useDtExchange,
  useDtMutation,
  useDtSetup,
  useDtWatchlist,
  usdt,
} from "../api";
import { AgentTokens } from "./AgentTokens";
import { RISK } from "./SignalDialogs";

const LEVELS: (keyof DtSizeRow)[] = ["safe", "medium", "risk", "high_risk"];
const ZERO: DtSizeRow = { safe: 0, medium: 0, risk: 0, high_risk: 0 };
const onError = (e: unknown) => toast(errorMessage(e), "error");

type Draft = Record<keyof DtSizeRow, string>;
const toDraft = (r: DtSizeRow): Draft => ({
  safe: String(r.safe),
  medium: String(r.medium),
  risk: String(r.risk),
  high_risk: String(r.high_risk),
});
const fromDraft = (d: Draft): DtSizeRow | null => {
  const r = {
    safe: Number(d.safe),
    medium: Number(d.medium),
    risk: Number(d.risk),
    high_risk: Number(d.high_risk),
  };
  return Object.values(r).every((v) => Number.isFinite(v) && v >= 0) &&
    Object.values(d).every((v) => v.trim() !== "")
    ? r
    : null;
};

function RowInputs({
  draft,
  onChange,
  label,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  label: string;
}) {
  return (
    <>
      {LEVELS.map((k) => (
        <Input
          key={k}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={draft[k]}
          onChange={(e) => onChange({ ...draft, [k]: e.target.value })}
          aria-label={`${label}: ${RISK[k].label} (USDT)`}
          className="min-w-0 text-right tabular-nums"
        />
      ))}
    </>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card space-y-3 p-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-fg-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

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
          Not connected. Put <code>BINANCE_API_KEY</code> and{" "}
          <code>BINANCE_API_SECRET</code> (spot trading only, no withdrawals,
          IP-restricted to the server) in the server&apos;s api.env and restart
          the API. For the testnet add{" "}
          <code>BINANCE_TRADE_URL=https://testnet.binance.vision</code>.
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
            {s.ok ? "Connected" : "Error"} · Binance{" "}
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

/** The coins the agent analyses every morning; it reads this list, it never changes it. */
function Watchlist() {
  const q = useDtWatchlist();
  const add = useDtMutation(dtApi.watchAdd);
  const set = useDtMutation(dtApi.watchSet);
  const remove = useDtMutation(dtApi.watchRemove);
  const [sym, setSym] = useState("");
  const coinIn = sym.trim().toUpperCase().replace(/USDT$/, "");
  return (
    <Section
      title="Watchlist"
      hint="The coins the Day Trader agent analyses every morning. Switch one off to skip it without losing it."
    >
      {q.isLoading ? (
        <Loading />
      ) : !q.data ? (
        <Alert>Could not load the watchlist: {errorMessage(q.error)}</Alert>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {q.data.length === 0 && (
            <span className="text-sm text-fg-muted">
              Empty: the agent has nothing to analyse.
            </span>
          )}
          {q.data.map((w) => (
            <span
              key={w.symbol}
              className={cx(
                "flex items-center gap-1 rounded-full border border-line py-0.5 pl-1 pr-1 text-sm",
                !w.enabled && "opacity-60",
              )}
            >
              <label className="flex cursor-pointer items-center gap-1.5 px-1.5">
                <input
                  type="checkbox"
                  checked={w.enabled}
                  disabled={set.isPending}
                  onChange={(e) =>
                    set.mutate(
                      { symbol: w.symbol, enabled: e.target.checked },
                      { onError },
                    )
                  }
                  aria-label={`Analyse ${coin(w.symbol)}`}
                />
                <span
                  className={cx("font-medium", !w.enabled && "line-through")}
                >
                  {coin(w.symbol)}
                </span>
              </label>
              <button
                type="button"
                className="rounded-full px-1.5 text-fg-subtle hover:text-danger-text"
                disabled={remove.isPending}
                onClick={() => remove.mutate(w.symbol, { onError })}
                aria-label={`Remove ${coin(w.symbol)}`}
                title="Remove"
              >
                ×
              </button>
            </span>
          ))}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!coinIn) return;
              add.mutate(`${coinIn}USDT`, {
                onSuccess: () => setSym(""),
                onError,
              });
            }}
          >
            <Input
              value={sym}
              onChange={(e) => setSym(e.target.value)}
              placeholder="SOL"
              aria-label="Coin to add"
              autoCapitalize="characters"
              className="w-24"
            />
            <Button size="sm" disabled={!coinIn || add.isPending}>
              Add
            </Button>
          </form>
        </div>
      )}
    </Section>
  );
}

function CoinRow({ symbol, row }: { symbol: string; row: DtSizeRow }) {
  const [d, setD] = useState(toDraft(row));
  useEffect(() => setD(toDraft(row)), [row]);
  const put = useDtMutation(dtApi.putCoin);
  const remove = useDtMutation(dtApi.removeCoin);
  const parsed = fromDraft(d);
  const dirty = parsed && LEVELS.some((k) => parsed[k] !== row[k]);
  return (
    <div className="grid grid-cols-[4.5rem_repeat(4,minmax(0,1fr))] items-center gap-2 sm:grid-cols-[6rem_repeat(4,minmax(0,1fr))_auto]">
      <span className="font-semibold">{coin(symbol)}</span>
      <RowInputs draft={d} onChange={setD} label={coin(symbol)} />
      <span className="col-span-full flex justify-end gap-1 sm:col-span-1">
        <Button
          size="sm"
          variant="primary"
          disabled={!dirty || put.isPending}
          onClick={() =>
            parsed &&
            put.mutate(
              { symbol, row: parsed },
              { onSuccess: () => toast("Saved"), onError },
            )
          }
        >
          Save
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={remove.isPending}
          onClick={() =>
            remove.mutate(symbol, {
              onSuccess: () => toast(`${coin(symbol)} uses the global setup`),
              onError,
            })
          }
        >
          Remove
        </Button>
      </span>
    </div>
  );
}

function Sizes() {
  const q = useDtSetup();
  const putGlobal = useDtMutation(dtApi.putGlobal);
  const putCoin = useDtMutation(dtApi.putCoin);
  const [g, setG] = useState<Draft>(toDraft(ZERO));
  const [max, setMax] = useState("0");
  const [add, setAdd] = useState({ symbol: "", d: toDraft(ZERO) });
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
  const addRow = fromDraft(add.d);
  const addSym = add.symbol.trim().toUpperCase().replace(/USDT$/, "");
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

      <Section
        title="Order size · per coin"
        hint="A coin with its own row uses it whole instead of the global row; remove it to fall back."
      >
        <div className="space-y-2">
          <div className="grid grid-cols-[4.5rem_repeat(4,minmax(0,1fr))] gap-2 sm:grid-cols-[6rem_repeat(4,minmax(0,1fr))_auto]">
            <span className="text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              Coin
            </span>
            {head}
            <span className="hidden w-[8.5rem] sm:block" />
          </div>
          {q.data.coins.map((c) => (
            <CoinRow key={c.symbol} symbol={c.symbol} row={c.row} />
          ))}
          <form
            className="grid grid-cols-[4.5rem_repeat(4,minmax(0,1fr))] items-center gap-2 border-t border-line pt-2 sm:grid-cols-[6rem_repeat(4,minmax(0,1fr))_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              if (!addRow || !addSym) return;
              putCoin.mutate(
                { symbol: `${addSym}USDT`, row: addRow },
                {
                  onSuccess: () => (
                    toast("Added"),
                    setAdd({ symbol: "", d: toDraft(ZERO) })
                  ),
                  onError,
                },
              );
            }}
          >
            <Input
              value={add.symbol}
              onChange={(e) => setAdd({ ...add, symbol: e.target.value })}
              placeholder="SOL"
              aria-label="Coin"
              autoCapitalize="characters"
            />
            <RowInputs
              draft={add.d}
              onChange={(d) => setAdd({ ...add, d })}
              label="New coin"
            />
            <span className="col-span-full flex justify-end sm:col-span-1">
              <Button
                size="sm"
                disabled={!addRow || !addSym || putCoin.isPending}
                className="sm:w-[8.5rem]"
              >
                Add coin
              </Button>
            </span>
          </form>
        </div>
      </Section>
    </>
  );
}

/** The exchange connection, the agent's watchlist, order sizes by risk level (global and per coin), and the agent's tokens. */
export function SetupTab() {
  return (
    <div className="space-y-4">
      <Exchange />
      <Watchlist />
      <Sizes />
      <Section
        title="Agent tokens"
        hint="The Day Trader agent in studio-hq calls the Agent API with one: download it for studio-hq when you create it."
      >
        <AgentTokens />
      </Section>
    </div>
  );
}
