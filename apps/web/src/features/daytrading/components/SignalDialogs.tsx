import {
  DT_FEE_PCT,
  type DtOrder,
  type DtRisk,
  type DtSignal,
} from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, Input, Select, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  capFor,
  coin,
  dtApi,
  formatPx,
  useDtExchange,
  useDtMutation,
  useDtSetup,
  useDtSignal,
  usdt,
  vnTime,
} from "../api";
import { Chip } from "./Chip";
import { SignalChart } from "./SignalChart";

export const RISK: Record<string, { label: string; tone: string }> = {
  safe: { label: "Safe", tone: "tone-green" },
  medium: { label: "Medium", tone: "tone-sky" },
  risk: { label: "Risk", tone: "tone-orange" },
  high_risk: { label: "High risk", tone: "tone-red" },
};

const onError = (e: unknown) => toast(errorMessage(e), "error");

/** The setup's 30m chart with entry / TP / SL drawn; for an order, its own fill and exit. */
export function ChartDialog({
  signalId,
  order,
  onClose,
}: {
  signalId: string;
  order?: DtOrder;
  onClose: () => void;
}) {
  const q = useDtSignal(signalId);
  const s = q.data;
  const end = order?.closedAt ?? s?.validTo;
  return (
    <Dialog open onClose={onClose} wide>
      <div className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <h2 className="text-base font-semibold">
            {s ? coin(s.symbol) : "Chart"}
          </h2>
          {s && <Chip map={RISK} k={s.risk} />}
          {s && (
            <span className="text-xs text-fg-subtle">
              Buy {formatPx(order?.price ?? s.entry)} · TP {formatPx(s.tp)} · SL{" "}
              {formatPx(s.sl)} · R:R {s.rr.toFixed(2)}
            </span>
          )}
        </div>
        {q.isLoading ? (
          <Loading />
        ) : q.error || !s ? (
          <Alert>Could not load the chart: {errorMessage(q.error)}</Alert>
        ) : (
          <>
            <SignalChart
              symbol={s.symbol}
              candles={s.chart}
              setup={{
                entry: order?.price ?? s.entry,
                tp: s.tp,
                sl: s.sl,
                from: Date.parse(order?.createdAt ?? s.validFrom),
                to: Date.parse(end ?? s.validTo),
                exit:
                  order?.exitPrice != null && order.closedAt
                    ? { at: Date.parse(order.closedAt), price: order.exitPrice }
                    : null,
              }}
            />
            {Object.keys(s.analysis).length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-fg-muted">
                  What the agent saw
                </summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-subtle p-3">
                  {JSON.stringify(s.analysis, null, 2)}
                </pre>
              </details>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

export function NoteDialog({
  signal,
  onClose,
}: {
  signal: DtSignal;
  onClose: () => void;
}) {
  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-3 p-5">
        <div className="flex items-center gap-2 pr-8">
          <h2 className="text-base font-semibold">{coin(signal.symbol)}</h2>
          <Chip map={RISK} k={signal.risk} />
          <span className="text-xs text-fg-subtle">
            {signal.source === "manual" ? "Manual setup" : "Agent"}
          </span>
        </div>
        <p className="whitespace-pre-line text-sm leading-relaxed">
          {signal.rationale || "No note."}
        </p>
        <p className="text-xs text-fg-subtle">
          Valid {vnTime(signal.validFrom)} → {vnTime(signal.validTo)} (Vietnam
          time)
          {signal.exitPrice != null && ` · exit ${formatPx(signal.exitPrice)}`}
        </p>
      </div>
    </Dialog>
  );
}

/** A real limit buy for the signal: size up to the cap for its risk level (coin row, else global). */
export function PlaceOrderDialog({
  signal,
  onClose,
}: {
  signal: DtSignal;
  onClose: () => void;
}) {
  const setup = useDtSetup();
  const exchange = useDtExchange();
  const cap = capFor(setup.data, signal.symbol, signal.risk);
  const [size, setSize] = useState<string | null>(null);
  const place = useDtMutation(dtApi.place);
  const left =
    setup.data && exchange.data
      ? setup.data.global.maxOpenUsdt -
        (exchange.data.openBySymbol?.[signal.symbol] ?? 0)
      : null;
  // filled from the size setup: the cap for this risk level, or the room left under the coin's open-orders maximum if less
  const suggested =
    cap != null && cap > 0
      ? left != null
        ? Math.max(0, Math.min(cap, Math.floor(left * 100) / 100))
        : cap
      : null;
  const shown = size ?? (suggested != null ? String(suggested) : "");
  const value = Number(shown) || 0;
  const own = !!setup.data?.coins.some((c) => c.symbol === signal.symbol);
  const ok =
    cap != null &&
    cap > 0 &&
    value > 0 &&
    value <= cap &&
    (left == null || value <= left);
  return (
    <Dialog open onClose={onClose}>
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          place.mutate(
            { signalId: signal.id, sizeUsdt: value },
            {
              onSuccess: (o) => {
                toast(
                  `Limit buy placed: ${formatPx(o.qty)} ${coin(o.symbol)} @ ${formatPx(o.price)}`,
                );
                onClose();
              },
              onError,
            },
          );
        }}
      >
        <div className="flex items-center gap-2 pr-8">
          <h2 className="text-base font-semibold">
            Place order · {coin(signal.symbol)}
          </h2>
          <Chip map={RISK} k={signal.risk} />
        </div>
        <dl className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-xs text-fg-subtle">Limit buy</dt>
            <dd className="tabular-nums">{formatPx(signal.entry)}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-subtle">Take profit</dt>
            <dd className="tabular-nums text-success-text">
              {formatPx(signal.tp)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-fg-subtle">Stop loss</dt>
            <dd className="tabular-nums text-danger-text">
              {formatPx(signal.sl)}
            </dd>
          </div>
        </dl>
        {exchange.data && !exchange.data.configured ? (
          <Alert>
            The exchange is not connected: set BINGX_API_KEY and
            BINGX_API_SECRET on the server.
          </Alert>
        ) : cap != null && cap > 0 && left != null && left <= 0 ? (
          <Alert>
            No room for another {coin(signal.symbol)} order: &ldquo;Most USDT
            in open orders, per coin&rdquo; is{" "}
            {usdt(setup.data?.global.maxOpenUsdt ?? 0)} and{" "}
            {usdt(exchange.data?.openBySymbol?.[signal.symbol] ?? 0)} is
            already in {coin(signal.symbol)} open orders. Raise it in Setup
            &rarr; Order size &middot; global.
          </Alert>
        ) : cap === 0 ? (
          <Alert>
            Orders are off for {RISK[signal.risk].label.toLowerCase()} signals
            on {coin(signal.symbol)} (size setup is 0). Change it in the Setup
            tab.
          </Alert>
        ) : (
          <label className="block space-y-1 text-sm">
            <span className="text-fg-muted">Size (USDT)</span>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={shown}
              onChange={(e) => setSize(e.target.value)}
            />
            <span className="block text-xs text-fg-subtle">
              Cap {usdt(cap)} (
              {own ? `${coin(signal.symbol)} setup` : "global setup"}) · room
              left {usdt(left)}
              {value > 0 &&
                ` · loss at SL ≈ ${usdt((value * (signal.entry - signal.sl)) / signal.entry + (value * 2 * DT_FEE_PCT) / 100)}`}
            </span>
          </label>
        )}
        <p className="text-xs text-fg-subtle">
          A GTC limit buy on{" "}
          {exchange.data?.exchange === "bingx" ? "BingX" : "Binance"}
          {exchange.data?.testnet ? " (testnet)" : ""}; once filled, TP and SL
          go on as one OCO order. Unfilled by {vnTime(signal.validTo)}, it is
          cancelled.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!ok || place.isPending || !exchange.data?.configured}
          >
            Place {value > 0 ? usdt(value) : ""} buy
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const RISKS: DtRisk[] = ["safe", "medium", "risk", "high_risk"];

/** A setup made by hand; this app draws its chart from Binance's public 30m candles. */
export function ManualSignalDialog({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({
    symbol: "",
    entry: "",
    tp: "",
    sl: "",
    risk: "medium" as DtRisk,
    validHours: "24",
    rationale: "",
  });
  const create = useDtMutation(dtApi.manual);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((v) => ({ ...v, [k]: e.target.value }));
  const [entry, tp, sl] = [Number(f.entry), Number(f.tp), Number(f.sl)];
  const long = sl > 0 && sl < entry && entry < tp;
  const rr = long ? ((tp - entry) / (entry - sl)).toFixed(2) : null;
  const symbol = f.symbol.trim().toUpperCase();
  return (
    <Dialog open onClose={onClose}>
      <form
        className="space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            {
              symbol: symbol.endsWith("USDT") ? symbol : `${symbol}USDT`,
              entry,
              take_profit: tp,
              stop_loss: sl,
              risk: f.risk,
              rationale: f.rationale,
              validHours: Number(f.validHours) || 24,
            },
            { onSuccess: () => (toast("Setup saved"), onClose()), onError },
          );
        }}
      >
        <h2 className="pr-8 text-base font-semibold">New setup (long)</h2>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <label className="space-y-1">
            <span className="text-fg-muted">Coin</span>
            <Input
              value={f.symbol}
              onChange={set("symbol")}
              placeholder="ETH"
              autoCapitalize="characters"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-fg-muted">Risk</span>
            <Select value={f.risk} onChange={set("risk")}>
              {RISKS.map((r) => (
                <option key={r} value={r}>
                  {RISK[r].label}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-1">
            <span className="text-fg-muted">Limit buy</span>
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min={0}
              value={f.entry}
              onChange={set("entry")}
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-fg-muted">Valid for (hours)</span>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={168}
              value={f.validHours}
              onChange={set("validHours")}
            />
          </label>
          <label className="space-y-1">
            <span className="text-fg-muted">Take profit</span>
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min={0}
              value={f.tp}
              onChange={set("tp")}
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-fg-muted">Stop loss</span>
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min={0}
              value={f.sl}
              onChange={set("sl")}
              required
            />
          </label>
        </div>
        <Textarea
          rows={3}
          value={f.rationale}
          onChange={set("rationale")}
          maxLength={4000}
          placeholder="Why (optional)"
        />
        <p className="text-xs text-fg-subtle">
          {f.entry && f.tp && f.sl
            ? long
              ? `R:R ${rr} before fees`
              : "Stop loss < limit buy < take profit"
            : "Stop loss < limit buy < take profit"}
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!long || !symbol || create.isPending}
          >
            Save setup
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
