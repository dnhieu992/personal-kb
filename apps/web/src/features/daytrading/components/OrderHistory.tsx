import { DT_FEE_PCT, type DtOrder, unrealisedPnl } from "@pkb/contracts";
import { type FormEvent, useEffect, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  coin,
  dtApi,
  formatPx,
  type OrderFilter,
  useCursorPager,
  useDtMutation,
  useDtOrders,
  useDtPrices,
  usdt,
  vnTime,
} from "../api";
import { Chip } from "./Chip";
import { Pager } from "./Pager";
import { ChartDialog, RISK } from "./SignalDialogs";

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Waiting fill", tone: "tone-sky" },
  open: { label: "Open", tone: "tone-violet" },
  closed: { label: "Closed", tone: "tone-gray" },
};
const REASON: Record<string, string> = {
  tp: "TP hit",
  sl: "SL hit",
  manual: "Closed by hand",
  sold: "Sold on exchange",
  cancelled: "Cancelled",
  expired: "Expired",
  rejected: "Rejected",
};
const FILTERS: [OrderFilter, string][] = [
  ["all", "All"],
  ["open", "Open"],
  ["closed", "Closed"],
];

const pnl = (v: number | null) =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)} USDT`;
const tone = (v: number | null) =>
  (v ?? 0) > 0 ? "text-success-text" : (v ?? 0) < 0 ? "text-danger-text" : "";
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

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
    <span title="Last price on the exchange, live" className="inline-flex flex-col items-end">
      <span>{formatPx(last)}</span>
      {move != null && (
        <span className={cx("text-2xs", tone(move))}>{pct(move)}</span>
      )}
    </span>
  );
}

/** P&L: realised once closed; while held, unrealised at the live price (fees in, the sale's estimated). */
function PnlCell({ o, last }: { o: DtOrder; last: number | undefined }) {
  if (o.status === "closed")
    return <span className={tone(o.pnlUsdt)}>{pnl(o.pnlUsdt)}</span>;
  const u = o.status === "open" && last != null ? unrealisedPnl(o, last) : null;
  if (u == null) return <span className="text-fg-subtle">—</span>;
  return (
    <span
      className="inline-flex flex-col items-end"
      title={`If the ${formatPx(o.heldQty)} ${coin(o.symbol)} held sold at ${formatPx(last ?? null)} now, after fees (the sale's estimated at ${DT_FEE_PCT}%)`}
    >
      <span className={tone(u)}>{pnl(u)}</span>
      <span className="text-2xs text-fg-subtle">unrealised</span>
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
  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-3 p-5">
        <h2 className="pr-8 text-base font-semibold">
          {o.status === "pending" ? "Cancel" : "Close"} {coin(o.symbol)} order?
        </h2>
        <p className="text-sm text-fg-muted">
          {o.status === "pending"
            ? `The limit buy at ${formatPx(o.price)} is cancelled on the exchange (anything already filled is sold at market).`
            : `${o.tp != null ? "TP/SL are cancelled and " : ""}${formatPx(o.heldQty)} ${coin(o.symbol)} is sold at market now. This cannot be undone.`}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            disabled={close.isPending}
            onClick={() =>
              close.mutate(o.id, {
                onSuccess: (r) => {
                  toast(
                    r.closeReason === "cancelled"
                      ? "Order cancelled"
                      : `Closed: ${r.pnlUsdt != null ? usdt(r.pnlUsdt) : "done"}`,
                  );
                  onClose();
                },
                onError: (e) => toast(errorMessage(e), "error"),
              })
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
const sig = (v: number) => Number(v.toPrecision(6));

/**
 * One exit level on its own line: a price to type, or a slider over MARKS from the price when the dialog opened
 * (up for TP, down for SL); below, its move from the fill and what it would bring.
 */
function ExitRow({
  kind,
  value,
  onValue,
  base,
  o,
}: {
  kind: "tp" | "sl";
  value: string;
  onValue: (v: string) => void;
  base: number | null;
  o: DtOrder;
}) {
  const sign = kind === "tp" ? 1 : -1;
  const n = Number(value);
  const entry = o.filledPrice ?? o.price;
  const away = base && n > 0 ? sig(((n - base) / base) * 100 * sign) : null;
  // the slider sits on the mark nearest to the price typed
  const idx =
    away == null
      ? 0
      : MARKS.reduce(
          (best, m, i) =>
            Math.abs(m - away) < Math.abs(MARKS[best] - away) ? i : best,
          0,
        );
  const label = kind === "tp" ? "Take profit" : "Stop loss";
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{label}</span>
        {away != null && (
          <span
            className={cx("text-xs", away < 0 ? "text-danger-text" : "text-fg-muted")}
          >
            {pct(away * sign)} from the price at open
            {away < 0 && ` (must be ${kind === "tp" ? "above" : "below"})`}
          </span>
        )}
      </div>
      <div className="flex items-center gap-3">
        <div className="w-32 shrink-0 sm:w-36">
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            aria-label={label}
            value={value}
            onChange={(e) => onValue(e.target.value)}
          />
        </div>
        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={MARKS.length - 1}
            step={1}
            value={idx}
            disabled={!base}
            aria-label={`${label} in % ${kind === "tp" ? "above" : "below"} the price now`}
            aria-valuetext={`${MARKS[idx]}%`}
            onChange={(e) =>
              base &&
              onValue(String(sig(base * (1 + (sign * MARKS[Number(e.target.value)]) / 100))))
            }
            className={cx(
              "block w-full",
              kind === "tp" ? "accent-success" : "accent-danger",
            )}
          />
          <div className="mt-0.5 flex justify-between text-2xs text-fg-subtle">
            {MARKS.map((m, i) => (
              <button
                key={m}
                type="button"
                disabled={!base}
                onClick={() =>
                  base && onValue(String(sig(base * (1 + (sign * m) / 100))))
                }
                className={cx(
                  "tabular-nums hover:text-fg",
                  i === idx && away != null && "font-semibold text-fg",
                )}
              >
                {m}%
              </button>
            ))}
          </div>
        </div>
      </div>
      <p
        className={cx(
          "text-xs",
          kind === "tp" ? "text-success-text" : "text-danger-text",
        )}
      >
        {n > 0
          ? `${pct(((n - entry) / entry) * 100)} from the fill · ${pnl(unrealisedPnl(o, n))}`
          : "\u00a0"}
      </p>
    </div>
  );
}

/**
 * Sets or moves TP / SL of a held position: one OCO sell on the exchange for the coins held, TP a limit above the
 * price, SL a stop-limit below it. Each on its own line, typed or picked on a % slider from the price when the dialog
 * opened; with none set yet, both start at that price.
 */
function ExitsDialog({
  o,
  last,
  onClose,
}: {
  o: DtOrder;
  last: number | undefined;
  onClose: () => void;
}) {
  const save = useDtMutation(dtApi.setExits);
  const fresh = o.tp == null && o.sl == null;
  const now = last != null ? String(last) : "";
  const [tp, setTp] = useState(o.tp != null ? String(o.tp) : now);
  const [sl, setSl] = useState(o.sl != null ? String(o.sl) : now);
  const [touched, setTouched] = useState(!fresh);
  // the sliders count from the price when the dialog opened (not the live one, so a level stays put)
  const [base, setBase] = useState<number | null>(last ?? null);
  // the price may arrive after the dialog opens: take it, and fill what is still empty, once
  useEffect(() => {
    if (last == null) return;
    setBase((b) => b ?? last);
    if (!fresh) return;
    setTp((v) => v || String(last));
    setSl((v) => v || String(last));
  }, [fresh, last]);
  const tpN = Number(tp);
  const slN = Number(sl);
  const entry = o.filledPrice ?? o.price;
  const problem =
    !(tpN > 0) || !(slN > 0)
      ? null
      : slN >= tpN
        ? "Stop loss must be below take profit."
        : last != null && tpN <= last
          ? `Take profit must be above the price now (${formatPx(last)}).`
          : last != null && slN >= last
            ? `Stop loss must be below the price now (${formatPx(last)}).`
            : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      { id: o.id, tp: tpN, sl: slN },
      {
        onSuccess: () => {
          toast(`TP / SL set on ${coin(o.symbol)}`);
          onClose();
        },
        onError: (err) => toast(errorMessage(err), "error"),
      },
    );
  };
  return (
    <Dialog open onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <div className="space-y-1">
          <h2 className="pr-8 text-base font-semibold">
            TP / SL for {coin(o.symbol)}
          </h2>
          <p className="text-sm text-fg-muted">
            {formatPx(o.heldQty)} {coin(o.symbol)} held · filled at{" "}
            {formatPx(entry)} · now {formatPx(last ?? null)}
          </p>
        </div>
        <ExitRow
          kind="tp"
          value={tp}
          onValue={(v) => {
            setTp(v);
            setTouched(true);
          }}
          base={base}
          o={o}
        />
        <div className="border-t border-line" />
        <ExitRow
          kind="sl"
          value={sl}
          onValue={(v) => {
            setSl(v);
            setTouched(true);
          }}
          base={base}
          o={o}
        />
        {!touched && fresh && tpN > 0 ? (
          <p className="text-xs text-fg-muted">
            Both start at the price when this opened ({formatPx(base)}): drag
            the sliders (or type) to set take profit above and stop loss below,
            then place.
          </p>
        ) : (
          problem && <Alert>{problem}</Alert>
        )}
        <p className="text-xs text-fg-subtle">
          One OCO sell order on the exchange for everything held: TP as a limit
          sell, SL as a stop-limit (sells a little under the stop if needed);
          when one fills, the other is cancelled.
          {o.tp != null && " The TP / SL now on the exchange are replaced."}{" "}
          Sales by hand on the exchange are no longer counted while it works.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={save.isPending || !(tpN > 0) || !(slN > 0) || !!problem}
          >
            {save.isPending
              ? "Placing…"
              : o.tp != null
                ? "Move TP / SL"
                : "Place TP / SL"}
          </Button>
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
  const q = useDtOrders(filter, pager.cursor);
  const [open, setOpen] = useState<{
    kind: "chart" | "close" | "exits";
    o: DtOrder;
  } | null>(null);
  const rows = q.data?.items ?? [];
  const prices = useDtPrices(
    rows.filter((o) => o.status !== "closed").map((o) => o.symbol),
  );
  const last = (o: DtOrder) => prices.data?.[o.symbol];
  const actions = (o: DtOrder) => (
    <span className="inline-flex items-center gap-1">
      {o.signalId && (
        <button
          type="button"
          onClick={() => setOpen({ kind: "chart", o })}
          className="rounded p-1.5 text-fg-subtle hover:bg-muted hover:text-fg"
          aria-label={`Chart of ${coin(o.symbol)}`}
          title="Chart"
        >
          <Icon name="chart" className="h-4 w-4" />
        </button>
      )}
      {o.status === "open" && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setOpen({ kind: "exits", o })}
          title={o.tp != null ? "Move TP / SL" : "Place TP / SL on the exchange"}
        >
          TP/SL
        </Button>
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
  const th = "px-4 py-2.5";
  const num = "px-4 py-3 text-right tabular-nums";

  return (
    <div className="space-y-4">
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

      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <Alert>Could not load orders: {errorMessage(q.error)}</Alert>
      ) : !rows.length ? (
        <EmptyState
          icon="wallet"
          title={
            filter === "all"
              ? "No real orders yet"
              : filter === "open"
                ? "No open orders"
                : "No closed orders"
          }
          description="Place one with Order on a signal (or ask the agent to); orders placed on the exchange by hand show up here too. Everything syncs with the exchange every minute."
        />
      ) : (
        <>
          <div className="space-y-2 md:hidden">
            {rows.map((o) => (
              <div key={o.id} className="card p-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{coin(o.symbol)}</span>
                  <span className="text-xs text-fg-subtle">
                    {vnTime(o.createdAt)}
                  </span>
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
                  <div className="flex items-end justify-end">{actions(o)}</div>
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
                  <th className={th}>Placed</th>
                  <th className={th}>Coin</th>
                  <th className={th}>Status</th>
                  <th className={cx(th, "text-right")}>Limit</th>
                  <th className={th}>Risk</th>
                  <th className={cx(th, "text-right")}>Size</th>
                  <th className={cx(th, "text-right")}>Filled</th>
                  <th className={cx(th, "text-right")}>TP / SL</th>
                  <th className={cx(th, "text-right")} title="Live while open; the sale price once closed">
                    Price
                  </th>
                  <th className={cx(th, "text-right")}>P&amp;L</th>
                  <th className={th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-fg-muted">
                      {vnTime(o.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      {coin(o.symbol)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusCell o={o} />
                    </td>
                    <td className={num}>{formatPx(o.price)}</td>
                    <td className="px-4 py-3">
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
                          title="None set: place them with TP/SL (or on the exchange)"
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
      <Pager
        page={pager.page}
        hasPrev={pager.hasPrev}
        hasNext={!!q.data?.nextCursor}
        onPrev={pager.prev}
        onNext={() => q.data?.nextCursor && pager.next(q.data.nextCursor)}
        busy={q.isFetching}
      />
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
      {open?.kind === "exits" && (
        <ExitsDialog
          o={open.o}
          last={last(open.o)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
