import type { DtOrder } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  coin,
  dtApi,
  formatPx,
  type OrderFilter,
  useCursorPager,
  useDtMutation,
  useDtOrders,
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
            : `${o.source === "app" ? "TP/SL are cancelled and " : ""}${formatPx((o.filledQty ?? 0) - (o.soldQty ?? 0))} ${coin(o.symbol)} is sold at market now. This cannot be undone.`}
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
    kind: "chart" | "close";
    o: DtOrder;
  } | null>(null);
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
      {o.status !== "closed" && (
        <Button size="sm" onClick={() => setOpen({ kind: "close", o })}>
          {o.status === "pending" ? "Cancel" : "Close"}
        </Button>
      )}
    </span>
  );
  const rows = q.data?.items ?? [];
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
                    <dt className="text-fg-subtle">Exit</dt>
                    <dd className="tabular-nums">{formatPx(o.exitPrice)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">P&amp;L</dt>
                    <dd
                      className={cx(
                        "tabular-nums",
                        (o.pnlUsdt ?? 0) > 0
                          ? "text-success-text"
                          : (o.pnlUsdt ?? 0) < 0 && "text-danger-text",
                      )}
                    >
                      {pnl(o.pnlUsdt)}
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
                  <th className={cx(th, "text-right")}>Exit</th>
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
                          title="Set on the exchange, if at all"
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
                    <td className={num}>{formatPx(o.exitPrice)}</td>
                    <td
                      className={cx(
                        num,
                        (o.pnlUsdt ?? 0) > 0
                          ? "text-success-text"
                          : (o.pnlUsdt ?? 0) < 0 && "text-danger-text",
                      )}
                    >
                      {pnl(o.pnlUsdt)}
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
    </div>
  );
}
