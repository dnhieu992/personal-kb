import type { DtOrder } from "@pkb/contracts";
import { errorMessage } from "@/shared/http";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { cx } from "@/shared/ui/primitives";
import {
  formatPx,
  type OrderFilter,
  useCursorPager,
  useDtOrders,
  vnTime,
} from "../api";
import { Chip } from "./Chip";
import { Pager } from "./Pager";

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Waiting fill", tone: "tone-sky" },
  open: { label: "Open", tone: "tone-violet" },
  closed: { label: "Closed", tone: "tone-gray" },
};
const REASON: Record<string, string> = {
  tp: "TP hit",
  sl: "SL hit",
  manual: "Closed by hand",
  cancelled: "Cancelled",
  expired: "Expired",
};
const FILTERS: [OrderFilter, string][] = [
  ["all", "All"],
  ["open", "Open"],
  ["closed", "Closed"],
];

const coin = (s: string) => s.replace(/USDT$/, "");
const pnl = (v: number | null) =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)} USDT`;

function StatusCell({ o }: { o: DtOrder }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Chip map={STATUS} k={o.status} />
      {o.closeReason && (
        <span className="text-xs text-fg-muted">{REASON[o.closeReason]}</span>
      )}
    </span>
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
          description="Orders show up here once exchange keys are connected (phase 3); you place them from Signals."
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
                  <span className="flex-1" />
                  <StatusCell o={o} />
                </div>
                <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-fg-subtle">Limit</dt>
                    <dd className="tabular-nums">{formatPx(o.price)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Qty</dt>
                    <dd className="tabular-nums">{formatPx(o.qty)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Filled</dt>
                    <dd className="tabular-nums">{formatPx(o.filledPrice)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Exit</dt>
                    <dd className="tabular-nums">{formatPx(o.exitPrice)}</dd>
                  </div>
                  <div className="col-span-2">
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
                </dl>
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
                  <th className={cx(th, "text-right")}>Qty</th>
                  <th className={cx(th, "text-right")}>Filled</th>
                  <th className={cx(th, "text-right")}>TP / SL</th>
                  <th className={cx(th, "text-right")}>Exit</th>
                  <th className={cx(th, "text-right")}>P&amp;L</th>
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
                    <td className={num}>{formatPx(o.qty)}</td>
                    <td className={num}>{formatPx(o.filledPrice)}</td>
                    <td className={cx(num, "whitespace-nowrap")}>
                      <span className="text-success-text">
                        {formatPx(o.tp)}
                      </span>{" "}
                      /{" "}
                      <span className="text-danger-text">{formatPx(o.sl)}</span>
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
    </div>
  );
}
