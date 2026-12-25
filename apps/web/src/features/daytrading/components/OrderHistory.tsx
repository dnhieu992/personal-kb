import { DT_FEE_PCT, type DtOrder, unrealisedPnl } from "@pkb/contracts";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx, Input, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  coin,
  dtApi,
  formatPx,
  type OrderFilter,
  useCursorPager,
  useDtMutation,
  type OrderRange,
  useDtOrders,
  useDtPrices,
  useDtSummary,
  usdt,
  vnTime,
} from "../api";
import { CoinName } from "./chart/CoinName";
import { Chip } from "./Chip";
import { hours, pct, pnl, REASON, tone } from "./order-format";
import { RangePicker, ReportCards } from "./OrdersReport";
import { Pager } from "./Pager";
import { PositionsTable } from "./PositionsTable";
import { PriceSlider, sig } from "./PriceSlider";
import { Stat } from "./Stat";
import { ChartDialog, RISK } from "./SignalDialogs";

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Waiting fill", tone: "tone-sky" },
  open: { label: "Open", tone: "tone-violet" },
  closed: { label: "Closed", tone: "tone-gray" },
};
const FILTERS: [OrderFilter, string][] = [
  ["all", "All"],
  ["open", "Open"],
  ["closed", "Closed"],
];

/**
 * Price: the live last price while the order is live (with the move from the fill once held), the average sale
 * price once closed.
 */
function PriceCell({ o, last }: { o: DtOrder; last: number | undefined }) {
  if (o.status === "closed")
    return <span title="Average sale price">{formatPx(o.exitPrice)}</span>;
  if (last == null) return <span className="text-fg-subtle">—</span>;
  const move =
    o.status === "open" && o.filledPrice
      ? ((last - o.filledPrice) / o.filledPrice) * 100
      : null;
  return (
    <span
      title="Last price on the exchange, live"
      className="inline-flex flex-col items-end"
    >
      <span>{formatPx(last)}</span>
      {move != null && (
        <span className={cx("text-2xs", tone(move))}>{pct(move)}</span>
      )}
    </span>
  );
}

/** Coins of the buy too few to sell: they stay in the wallet and are left out of the P&L. */
const dustNote = (o: DtOrder) =>
  o.dustQty
    ? `${formatPx(o.dustQty)} ${coin(o.symbol)} of the buy is too little to sell: it stays in your wallet and is left out of this figure`
    : undefined;

/** P&L: realised once closed; while held, unrealised at the live price (fees in, the sale's estimated). */
function PnlCell({ o, last }: { o: DtOrder; last: number | undefined }) {
  if (o.status === "closed")
    return (
      <span
        className={cx("whitespace-nowrap", tone(o.pnlUsdt))}
        title={dustNote(o)}
      >
        {pnl(o.pnlUsdt)}
      </span>
    );
  const u = o.status === "open" && last != null ? unrealisedPnl(o, last) : null;
  if (u == null) return <span className="text-fg-subtle">—</span>;
  return (
    <span
      className="inline-flex flex-col items-end"
      title={`If the ${formatPx(o.heldQty)} ${coin(o.symbol)} held sold at ${formatPx(last ?? null)} now, after fees (the sale's estimated at ${DT_FEE_PCT}%)${dustNote(o) ? `. ${dustNote(o)}` : ""}`}
    >
      <span className={cx("whitespace-nowrap", tone(u))}>{pnl(u)}</span>
      <span className="text-2xs text-fg-subtle">unrealised</span>
    </span>
  );
}

/** Hours from the fill to the sale (to now while still held); null until it fills. */
const heldHours = (o: DtOrder) =>
  o.filledAt
    ? Math.max(
        0,
        ((o.closedAt ? Date.parse(o.closedAt) : Date.now()) -
          Date.parse(o.filledAt)) /
          3_600_000,
      )
    : null;

/** Holding time in hours: one decimal under 100h, whole hours above; ticks on while the position is held. */
function HeldCell({ o }: { o: DtOrder }) {
  const h = heldHours(o);
  if (h == null || !o.filledAt)
    return <span className="text-fg-subtle">—</span>;
  return (
    <span
      className="whitespace-nowrap"
      title={
        o.closedAt
          ? `Held from ${vnTime(o.filledAt)} to ${vnTime(o.closedAt)}`
          : `Held since ${vnTime(o.filledAt)}, still open`
      }
    >
      {hours(h)}
    </span>
  );
}

/** Placed on the exchange by hand and synced in: no risk level, the badge says where it came from. */
const SOURCE = { exchange: { label: "From exchange", tone: "tone-amber" } };

function RiskCell({ o }: { o: DtOrder }) {
  return o.source === "exchange" ? (
    <span title="Placed on the exchange by hand; synced in every minute">
      <Chip map={SOURCE} k="exchange" />
    </span>
  ) : (
    <Chip map={RISK} k={o.risk} />
  );
}

/** Share of a held position already sold (a position from the exchange can be sold there in parts). */
const soldPct = (o: DtOrder) =>
  o.status === "open" && o.soldQty && o.filledQty
    ? Math.min(100, Math.round((o.soldQty / o.filledQty) * 100))
    : null;

function StatusCell({ o }: { o: DtOrder }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Chip map={STATUS} k={o.status} />
      {o.closeReason && (
        <span className="text-xs text-fg-muted">{REASON[o.closeReason]}</span>
      )}
      {soldPct(o) != null && (
        <span className="text-xs text-fg-muted">{soldPct(o)}% sold</span>
      )}
      {o.error && (
        <span className="text-danger-text" title={o.error} aria-label={o.error}>
          <Icon name="alert" className="h-3.5 w-3.5" />
        </span>
      )}
    </span>
  );
}

/** Asks before closing: a waiting buy is cancelled, a held position sells at market. */
function CloseDialog({ o, onClose }: { o: DtOrder; onClose: () => void }) {
  const close = useDtMutation(dtApi.close);
  const [reason, setReason] = useState("");
  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-3 p-5">
        <h2 className="pr-8 text-base font-semibold">
          {o.status === "pending" ? "Cancel" : "Close"} {coin(o.symbol)} order?
        </h2>
        <p className="text-sm text-fg-muted">
          {o.status === "pending"
            ? `The limit buy at ${formatPx(o.price)} is cancelled on the exchange (anything already filled is sold at market).`
            : `${o.tp != null || o.sl != null ? "Its TP / SL on the exchange are cancelled and " : ""}${formatPx(o.heldQty)} ${coin(o.symbol)} is sold at market now. This cannot be undone.`}
        </p>
        {o.status === "open" && (
          <Textarea
            rows={2}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why sell now? Claude learns from it"
            aria-label="Why you sell"
          />
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            disabled={close.isPending}
            onClick={() =>
              close.mutate(
                { id: o.id, reason: reason.trim() },
                {
                  onSuccess: (r) => {
                    toast(
                      r.closeReason === "cancelled"
                        ? "Order cancelled"
                        : `Closed: ${r.pnlUsdt != null ? usdt(r.pnlUsdt) : "done"}`,
                    );
                    onClose();
                  },
                  onError: (e) => toast(errorMessage(e), "error"),
                },
              )
            }
          >
            {o.status === "pending" ? "Cancel order" : "Sell at market"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Steps of the TP / SL sliders: % above (TP) or below (SL) the price when the dialog opened. */
const MARKS = [0, 1, 2, 3, 5, 7];
type ExitKind = "tp" | "sl";
const EXIT = {
  tp: {
    name: "Take profit",
    short: "TP",
    dot: "bg-success",
    chip: "tone-green",
  },
  sl: { name: "Stop loss", short: "SL", dot: "bg-danger", chip: "tone-red" },
} as const;

/**
 * The price of one exit, top to bottom: what is picked (% from the price at open), the price (typed), a slider over
 * MARKS (up for TP, down for SL), then what it would mean against the fill.
 */
function ExitBlock({
  kind,
  value,
  onValue,
  base,
  o,
}: {
  kind: ExitKind;
  value: string;
  onValue: (v: string) => void;
  base: number | null;
  o: DtOrder;
}) {
  const tp = kind === "tp";
  const sign = tp ? 1 : -1;
  const n = Number(value);
  const entry = o.filledPrice ?? o.price;
  /** % from the price at open, in this exit's own direction (negative = wrong side) */
  const away = base && n > 0 ? sig(((n - base) / base) * 100 * sign) : null;
  const pick = (m: number) =>
    base && onValue(String(sig(base * (1 + (sign * m) / 100))));
  const label = EXIT[kind].name;
  const result = n > 0 ? unrealisedPnl(o, n) : null;
  return (
    <section className="space-y-3 rounded-xl border border-line p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-fg-muted">
          {tp ? "Sell at" : "Sell if the price falls to"}
        </span>
        {away == null ? null : away <= 0 ? (
          <span className="chip tone-gray">
            {away === 0 ? "At the price" : "Wrong side of the price"}
          </span>
        ) : (
          <span className={cx("chip tabular-nums", EXIT[kind].chip)}>
            {pct(away * sign)}
          </span>
        )}
      </div>

      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          aria-label={`${label} price`}
          className="pr-14 text-base tabular-nums"
          value={value}
          onChange={(e) => onValue(e.target.value)}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-fg-subtle">
          USDT
        </span>
      </div>

      <PriceSlider
        marks={MARKS}
        value={away}
        active={away != null && away >= 0}
        onPick={pick}
        disabled={!base}
        label={`${label}, % ${tp ? "above" : "below"} the price now`}
        tone={tp ? "success" : "danger"}
      />

      <div className="flex items-center justify-between border-t border-line pt-3 text-xs">
        <span className="text-fg-muted">
          {n > 0 ? `${pct(((n - entry) / entry) * 100)} from your fill` : "—"}
        </span>
        <span className={cx("font-semibold tabular-nums", tone(result))}>
          {result == null ? "—" : pnl(result)}
        </span>
      </div>
    </section>
  );
}

/**
 * Sets, moves or removes one exit of a held position, TP or SL, on its own. On the exchange TP alone is a limit sell,
 * SL alone a stop-limit sell; with the other one set too, both go on as one OCO. The price starts at the one set, or
 * at the live price when the dialog opened, and is typed or picked on a % slider from there.
 */
function ExitDialog({
  o,
  kind,
  last,
  onClose,
}: {
  o: DtOrder;
  kind: ExitKind;
  last: number | undefined;
  onClose: () => void;
}) {
  const save = useDtMutation(dtApi.setExits);
  const meta = EXIT[kind];
  const tp = kind === "tp";
  const current = tp ? o.tp : o.sl;
  const other = tp ? o.sl : o.tp;
  const [value, setValue] = useState(
    current != null ? String(current) : last != null ? String(last) : "",
  );
  const [touched, setTouched] = useState(current != null);
  const [reason, setReason] = useState("");
  // the slider counts from the price when the dialog opened (not the live one, so a level stays put)
  const [base, setBase] = useState<number | null>(last ?? null);
  // the price may arrive after the dialog opens: take it, and fill the box if still empty, once
  useEffect(() => {
    if (last == null) return;
    setBase((b) => b ?? last);
    setValue((v) => v || String(last));
  }, [last]);
  const n = Number(value);
  const entry = o.filledPrice ?? o.price;
  const problem = !(n > 0)
    ? "Enter a price."
    : tp && last != null && n <= last
      ? `Take profit must be above the price now (${formatPx(last)}).`
      : !tp && last != null && n >= last
        ? `Stop loss must be below the price now (${formatPx(last)}).`
        : other != null && (tp ? n <= other : n >= other)
          ? tp
            ? `Take profit must be above the stop loss (${formatPx(other)}).`
            : `Stop loss must be below the take profit (${formatPx(other)}).`
          : null;
  const ref = last ?? base;
  const rr =
    !problem && other != null && ref
      ? tp
        ? (n - ref) / (ref - other)
        : (other - ref) / (ref - n)
      : null;
  const send = (v: number | null) =>
    save.mutate(
      { id: o.id, [kind]: v, reason: reason.trim() },
      {
        onSuccess: () => {
          toast(
            v == null
              ? `${meta.short} removed from ${coin(o.symbol)}`
              : `${meta.short} ${current != null ? "moved" : "placed"} on ${coin(o.symbol)}`,
          );
          onClose();
        },
        onError: (err) => toast(errorMessage(err), "error"),
      },
    );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(n);
  };
  return (
    <Dialog open onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <div className="space-y-3">
          <div>
            <h2 className="flex items-center gap-2 pr-8 text-base font-semibold">
              <span className={cx("h-2 w-2 rounded-full", meta.dot)} />
              {current != null ? "Move" : "Set"} {meta.name.toLowerCase()} ·{" "}
              {coin(o.symbol)}
            </h2>
            <p className="mt-1 text-xs text-fg-muted">
              {tp
                ? "A limit sell on the exchange for everything held."
                : "A stop-limit sell on the exchange for everything held: when the price falls to it, it sells (a little under, if it has to)."}{" "}
              {other != null &&
                `With the ${tp ? "stop loss" : "take profit"} at ${formatPx(other)} already, both go on as one OCO: when one fills, the other is cancelled.`}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-3 rounded-lg bg-subtle px-3 py-2.5">
            <Stat label="Held">
              {formatPx(o.heldQty)} {coin(o.symbol)}
            </Stat>
            <Stat label="Filled at">{formatPx(entry)}</Stat>
            <Stat label="Now">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
                {formatPx(last ?? null)}
              </span>
            </Stat>
          </dl>
        </div>

        <ExitBlock
          kind={kind}
          value={value}
          onValue={(v) => {
            setValue(v);
            setTouched(true);
          }}
          base={base}
          o={o}
        />
        <Textarea
          rows={2}
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={`Why ${current != null ? "move" : "put"} the ${meta.short} here? Claude learns from it`}
          aria-label={`Why this ${meta.name.toLowerCase()}`}
        />

        <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-xs">
            {!touched ? (
              <span className="text-fg-muted">
                Starts at {formatPx(base)}: pick a % or type a price.
              </span>
            ) : problem ? (
              <span className="text-danger-text">{problem}</span>
            ) : rr != null ? (
              <span
                className="text-fg-muted"
                title="From the price now, with the other exit already set"
              >
                Reward : risk{" "}
                <span className="font-semibold text-fg tabular-nums">
                  1 : {rr.toFixed(2)}
                </span>
              </span>
            ) : null}
          </p>
          <div className="flex shrink-0 items-center justify-end gap-2">
            {current != null && (
              <Button
                type="button"
                variant="ghost"
                className="text-danger-text"
                disabled={save.isPending}
                onClick={() => send(null)}
                title={`Cancels this ${meta.short} order on the exchange`}
              >
                Remove {meta.short}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={save.isPending || !!problem}
            >
              {save.isPending
                ? "Placing…"
                : `${current != null ? "Move" : "Place"} ${meta.short}`}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

/** Real exchange orders, newest first: filter by open / closed, page by page. */
export function OrderHistory({
  filter,
  onFilter,
}: {
  filter: OrderFilter;
  onFilter: (f: OrderFilter) => void;
}) {
  const pager = useCursorPager();
  const [range, setRange] = useState<OrderRange>({ key: "7d" });
  // Orders: every buy on its own · Positions: a coin's DCA buys grouped until all are sold
  const [view, setView] = useState<"orders" | "positions">("orders");
  const q = useDtOrders(filter, range, pager.cursor);
  const summary = useDtSummary(range);
  const [open, setOpen] = useState<{
    kind: "chart" | "close" | ExitKind;
    o: DtOrder;
  } | null>(null);
  const rows = q.data?.items ?? [];
  // one live price feed for the report and the table
  const prices = useDtPrices([
    ...rows.filter((o) => o.status !== "closed").map((o) => o.symbol),
    ...(summary.data?.open.map((o) => o.symbol) ?? []),
  ]);
  const last = (o: DtOrder) => prices.data?.[o.symbol];
  const actions = (o: DtOrder) => (
    <span className="inline-flex items-center gap-1">
      {o.signalId && (
        <button
          type="button"
          onClick={() => setOpen({ kind: "chart", o })}
          className="rounded p-1.5 text-fg-subtle hover:bg-muted hover:text-fg"
          aria-label={`Signal setup of ${coin(o.symbol)}`}
          title="Signal setup: entry, TP and SL on the M30 chart"
        >
          <Icon name="target" className="h-4 w-4" />
        </button>
      )}
      {o.status === "open" && (
        <span className="inline-flex h-8 overflow-hidden rounded-lg border border-line bg-surface">
          {(["tp", "sl"] as const).map((k) => {
            const set = (k === "tp" ? o.tp : o.sl) != null;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setOpen({ kind: k, o })}
                title={`${set ? "Move" : "Set"} ${EXIT[k].name.toLowerCase()} on the exchange`}
                className={cx(
                  "inline-flex items-center gap-1 px-2 text-xs font-medium transition-colors",
                  k === "tp"
                    ? "text-success-text hover:bg-success-soft"
                    : "border-l border-line text-danger-text hover:bg-danger-soft",
                )}
              >
                <Icon name={set ? "check" : "plus"} className="h-3 w-3" />
                {EXIT[k].short}
              </button>
            );
          })}
        </span>
      )}
      {o.status !== "closed" && (
        <Button
          size="sm"
          onClick={() => setOpen({ kind: "close", o })}
          title={
            o.status === "pending"
              ? "Cancel the limit buy on the exchange"
              : "Sell everything held at market now"
          }
        >
          {o.status === "pending" ? "Cancel" : "Close"}
        </Button>
      )}
    </span>
  );
  const th = "px-3 py-2.5";
  const num = "px-3 py-3 text-right tabular-nums";

  return (
    <div className="space-y-4">
      <ReportCards
        summary={summary.data}
        prices={prices.data}
        loading={summary.isFetching}
      />
      {summary.error && (
        <Alert>Could not load the report: {errorMessage(summary.error)}</Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border border-line bg-surface p-0.5"
            role="group"
            aria-label="View"
          >
            {(
              [
                ["orders", "Orders", "Every buy on its own"],
                [
                  "positions",
                  "Positions",
                  "A coin's DCA buys together, from the first until all are sold",
                ],
              ] as const
            ).map(([v, label, title]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                title={title}
                onClick={() => {
                  pager.reset();
                  setView(v);
                }}
                className={cx(
                  "rounded-md px-3 py-1 text-[13px]",
                  view === v
                    ? "bg-accent-soft font-medium text-accent-text"
                    : "text-fg-muted hover:text-fg",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div
            className="inline-flex rounded-lg border border-line bg-surface p-0.5"
            role="group"
            aria-label="Order status"
          >
            {FILTERS.map(([f, label]) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => {
                  pager.reset();
                  onFilter(f);
                }}
                className={cx(
                  "rounded-md px-3 py-1 text-[13px]",
                  filter === f
                    ? "bg-accent-soft font-medium text-accent-text"
                    : "text-fg-muted hover:text-fg",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <RangePicker
          value={range}
          onChange={(r) => {
            pager.reset();
            setRange(r);
          }}
        />
      </div>

      {view === "positions" ? (
        <PositionsTable filter={filter} range={range} pager={pager} />
      ) : q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <Alert>Could not load orders: {errorMessage(q.error)}</Alert>
      ) : !rows.length ? (
        <EmptyState
          icon="wallet"
          title={
            filter === "all"
              ? "No positions in this range"
              : filter === "open"
                ? "No open positions in this range"
                : "No closed positions in this range"
          }
          description="A position shows up here once its buy fills; limit buys still waiting are under Signals → Ordering. Buys placed on the exchange by hand show up here too once filled. Everything syncs with the exchange every minute."
        />
      ) : (
        <>
          <div className="space-y-2 md:hidden">
            {rows.map((o) => (
              <div key={o.id} className="card p-3">
                <div className="flex items-center gap-2">
                  <CoinName symbol={o.symbol} orderId={o.id} />
                  <RiskCell o={o} />
                  <span className="flex-1" />
                  <StatusCell o={o} />
                </div>
                <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-fg-subtle">Limit</dt>
                    <dd className="tabular-nums">{formatPx(o.price)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Size</dt>
                    <dd className="tabular-nums">{usdt(o.sizeUsdt)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Filled</dt>
                    <dd className="tabular-nums">{formatPx(o.filledPrice)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">
                      {o.status === "closed" ? "Exit" : "Price"}
                    </dt>
                    <dd className="tabular-nums">
                      <PriceCell o={o} last={last(o)} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">P&amp;L</dt>
                    <dd className="tabular-nums">
                      <PnlCell o={o} last={last(o)} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Held</dt>
                    <dd className="tabular-nums">
                      <HeldCell o={o} />
                    </dd>
                  </div>
                  <div className="col-span-3 flex justify-end">
                    {actions(o)}
                  </div>
                </dl>
                {o.error && (
                  <p className="mt-2 break-words text-xs text-danger-text">
                    {o.error}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className={th}>Coin</th>
                  <th className={th}>Status</th>
                  <th className={cx(th, "text-right")}>Limit</th>
                  <th className={th}>Risk</th>
                  <th className={cx(th, "text-right")}>Size</th>
                  <th className={cx(th, "text-right")}>Filled</th>
                  <th className={cx(th, "text-right")}>TP / SL</th>
                  <th
                    className={cx(th, "text-right")}
                    title="Live while open; the sale price once closed"
                  >
                    Price
                  </th>
                  <th className={cx(th, "text-right")}>P&amp;L</th>
                  <th
                    className={cx(th, "text-right")}
                    title="Hours from the fill to the sale (to now while open)"
                  >
                    Held
                  </th>
                  <th className={th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">
                      <CoinName symbol={o.symbol} orderId={o.id} />
                    </td>
                    <td className="px-3 py-3">
                      <StatusCell o={o} />
                    </td>
                    <td className={num}>{formatPx(o.price)}</td>
                    <td className="px-3 py-3">
                      <RiskCell o={o} />
                    </td>
                    <td
                      className={cx(num, "whitespace-nowrap")}
                      title={`${formatPx(o.qty)} ${coin(o.symbol)}`}
                    >
                      {usdt(o.sizeUsdt)}
                    </td>
                    <td className={num}>{formatPx(o.filledPrice)}</td>
                    <td className={cx(num, "whitespace-nowrap")}>
                      {o.tp == null && o.sl == null ? (
                        <span
                          className="text-fg-subtle"
                          title="None set: add them with the TP / SL buttons (or on the exchange)"
                        >
                          —
                        </span>
                      ) : (
                        <>
                          <span className="text-success-text">
                            {formatPx(o.tp)}
                          </span>{" "}
                          /{" "}
                          <span className="text-danger-text">
                            {formatPx(o.sl)}
                          </span>
                        </>
                      )}
                    </td>
                    <td className={num}>
                      <PriceCell o={o} last={last(o)} />
                    </td>
                    <td className={num}>
                      <PnlCell o={o} last={last(o)} />
                    </td>
                    <td className={num}>
                      <HeldCell o={o} />
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right">
                      {actions(o)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {view === "orders" && (
        <Pager
          page={pager.page}
          hasPrev={pager.hasPrev}
          hasNext={!!q.data?.nextCursor}
          onPrev={pager.prev}
          onNext={() => q.data?.nextCursor && pager.next(q.data.nextCursor)}
          busy={q.isFetching}
        />
      )}
      {open?.kind === "chart" && open.o.signalId && (
        <ChartDialog
          signalId={open.o.signalId}
          order={open.o}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "close" && (
        <CloseDialog o={open.o} onClose={() => setOpen(null)} />
      )}
      {(open?.kind === "tp" || open?.kind === "sl") && (
        <ExitDialog
          o={open.o}
          kind={open.kind}
          last={last(open.o)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
