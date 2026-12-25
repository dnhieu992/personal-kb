import {
  type DtPosition,
  type DtPositionBuy,
  unrealisedPnl,
} from "@pkb/contracts";
import { Fragment, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Icon } from "@/shared/ui/icons";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { cx } from "@/shared/ui/primitives";
import {
  coin,
  formatPx,
  type OrderFilter,
  type OrderRange,
  useCursorPager,
  useDtPositions,
  useDtPrices,
  usdt,
  vnTime,
} from "../api";
import { CoinName } from "./chart/CoinName";
import { Chip } from "./Chip";
import { hours, pnl, REASON, tone } from "./order-format";
import { Pager } from "./Pager";

export const STATUS = {
  open: { label: "Holding", tone: "tone-violet" },
  closed: { label: "Closed", tone: "tone-gray" },
};
/** Where a buy came from: the agent, the page, or the exchange's app by hand. */
const SOURCE = {
  llm: { label: "LLM", tone: "tone-sky" },
  app: { label: "App", tone: "tone-green" },
  exchange: { label: "Exchange", tone: "tone-amber" },
};

/** First buy to the last sale, or to now while held. */
export const heldHours = (p: DtPosition) =>
  Math.max(
    0,
    ((p.lastSaleAt ? Date.parse(p.lastSaleAt) : Date.now()) -
      Date.parse(p.firstBuyAt)) /
      3_600_000,
  );

/** Realised so far, plus the unrealised P&L at the live price while held. */
export function PnlCell({ p, last }: { p: DtPosition; last: number | undefined }) {
  const u = p.status === "open" && last != null ? unrealisedPnl(p, last) : null;
  if (p.status === "closed" || u == null)
    return (
      <span className={cx("whitespace-nowrap", tone(p.realisedUsdt))}>
        {p.status === "open" && p.realisedUsdt === 0
          ? "—"
          : pnl(p.realisedUsdt)}
      </span>
    );
  return (
    <span className="inline-flex flex-col items-end">
      <span className={cx("whitespace-nowrap", tone(u))}>{pnl(u)}</span>
      <span className="text-2xs text-fg-subtle">
        unrealised
        {p.realisedUsdt !== 0 && ` · ${pnl(p.realisedUsdt)} realised`}
      </span>
    </span>
  );
}

/** One line of the timeline: a buy, then its sale once it is sold (or what has been sold of it so far). */
function BuyLines({
  b,
  n,
  symbol,
}: {
  b: DtPositionBuy;
  /** which buy of the position it is, to refer to it in a review; null when it is the only one */
  n: number | null;
  symbol: string;
}) {
  const sold = b.status === "closed" && b.closedAt;
  return (
    <>
      <li className="grid grid-cols-[8rem_3rem_1fr_auto] items-center gap-x-3 gap-y-1 py-1.5 text-xs sm:grid-cols-[9rem_3rem_1fr_6rem_6rem_7rem]">
        <span className="text-fg-muted">{vnTime(b.at)}</span>
        <span className="whitespace-nowrap font-semibold text-success-text">
          BUY {n}
        </span>
        <span className="tabular-nums">
          {formatPx(b.price)} × {formatPx(b.qty)} {coin(symbol)}
        </span>
        <span className="text-right tabular-nums">{usdt(b.usdt)}</span>
        <span className="hidden sm:block">
          <Chip map={SOURCE} k={b.source} />
        </span>
        <span
          className="hidden text-right tabular-nums text-fg-muted sm:block"
          title="Average buy price of the run once this buy is in"
        >
          avg {formatPx(b.avgAfter)}
        </span>
      </li>
      {sold ? (
        <li className="grid grid-cols-[8rem_3rem_1fr_auto] items-center gap-x-3 py-1.5 text-xs sm:grid-cols-[9rem_3rem_1fr_6rem_6rem_7rem]">
          <span className="text-fg-muted">{vnTime(b.closedAt!)}</span>
          <span
            className="whitespace-nowrap font-semibold text-danger-text"
            title={n ? `The sale of buy ${n}` : undefined}
          >
            SELL {n}
          </span>
          <span className="tabular-nums">
            {b.soldQty
              ? `${formatPx(b.exitPrice)} × ${formatPx(b.soldQty)} ${coin(symbol)}`
              : "—"}
          </span>
          <span className={cx("text-right tabular-nums", tone(b.pnlUsdt))}>
            {pnl(b.pnlUsdt)}
          </span>
          <span className="hidden text-fg-muted sm:block">
            {b.closeReason ? REASON[b.closeReason] : ""}
          </span>
          <span className="hidden sm:block" />
        </li>
      ) : b.soldQty ? (
        <li className="py-1 pl-[11rem] text-xs text-fg-muted sm:pl-[12rem]">
          {formatPx(b.soldQty)} {coin(symbol)} sold so far
        </li>
      ) : null}
    </>
  );
}

export function Timeline({ p }: { p: DtPosition }) {
  return (
    <ul className="divide-y divide-line">
      {p.buys.map((b, i) => (
        <BuyLines
          key={b.orderId}
          b={b}
          n={p.buys.length > 1 ? i + 1 : null}
          symbol={p.symbol}
        />
      ))}
    </ul>
  );
}

/**
 * Order history → Positions: each coin's DCA runs, from a buy while the coin was not held until everything bought in
 * it is sold. A row opens into its buys (with where each came from and the average after it) and their sales.
 */
export function PositionsTable({
  filter,
  range,
  pager,
}: {
  filter: OrderFilter;
  range: OrderRange;
  pager: ReturnType<typeof useCursorPager>;
}) {
  const q = useDtPositions(filter, range, pager.cursor);
  const rows = q.data?.items ?? [];
  const prices = useDtPrices(
    rows.filter((p) => p.status === "open").map((p) => p.symbol),
  );
  const last = (p: DtPosition) => prices.data?.[p.symbol];
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpenIds((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const th = "px-3 py-2.5";
  const num = "px-3 py-3 text-right tabular-nums";

  if (q.isLoading) return <Loading />;
  if (q.error)
    return <Alert>Could not load positions: {errorMessage(q.error)}</Alert>;
  return (
    <>
      {!rows.length ? (
        <EmptyState
          icon="wallet"
          title="No positions in this range"
          description="A position is a coin's buys from the first one while you did not hold it until everything is sold: every DCA buy in between (from the agent, this page or the exchange's app) shows inside it."
        />
      ) : (
        <>
          <div className="space-y-2 md:hidden">
            {rows.map((p) => (
              <div key={p.id} className="card p-3">
                <button
                  type="button"
                  className="flex w-full items-center gap-2 text-left"
                  onClick={() => toggle(p.id)}
                  aria-expanded={openIds.has(p.id)}
                >
                  <span className="font-semibold">{coin(p.symbol)}</span>
                  <span className="text-xs text-fg-subtle">
                    {vnTime(p.firstBuyAt)}
                  </span>
                  <span className="flex-1" />
                  <Chip map={STATUS} k={p.status} />
                </button>
                <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-fg-subtle">Buys</dt>
                    <dd className="tabular-nums">{p.buys.length}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Total in</dt>
                    <dd className="tabular-nums">{usdt(p.boughtUsdt)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Avg price</dt>
                    <dd className="tabular-nums">{formatPx(p.avgPrice)}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Held</dt>
                    <dd className="tabular-nums">{hours(heldHours(p))}</dd>
                  </div>
                  <div className="col-span-2 text-right">
                    <dt className="text-fg-subtle">P&amp;L</dt>
                    <dd className="tabular-nums">
                      <PnlCell p={p} last={last(p)} />
                    </dd>
                  </div>
                </dl>
                {openIds.has(p.id) && (
                  <div className="mt-2 border-t border-line pt-1">
                    <Timeline p={p} />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
                <tr>
                  <th className={th}>
                    <span className="sr-only">Open</span>
                  </th>
                  <th className={th}>First buy</th>
                  <th className={th}>Coin</th>
                  <th className={th}>Status</th>
                  <th className={cx(th, "text-right")}>Buys</th>
                  <th className={cx(th, "text-right")}>Total in</th>
                  <th className={cx(th, "text-right")}>Avg price</th>
                  <th
                    className={cx(th, "text-right")}
                    title="Hours from the first buy to the last sale (to now while held)"
                  >
                    Held
                  </th>
                  <th className={cx(th, "text-right")}>P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const isOpen = openIds.has(p.id);
                  return (
                    <Fragment key={p.id}>
                      <tr
                        className="cursor-pointer border-b border-line last:border-0 hover:bg-subtle"
                        onClick={() => toggle(p.id)}
                      >
                        <td className="w-8 px-3 py-3">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Hide" : "Show"} the buys of ${coin(p.symbol)}`}
                            className="text-fg-subtle"
                          >
                            <Icon
                              name="chevron-right"
                              className={cx(
                                "h-4 w-4 transition-transform",
                                isOpen && "rotate-90",
                              )}
                            />
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-fg-muted">
                          {vnTime(p.firstBuyAt)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <CoinName symbol={p.symbol} />
                        </td>
                        <td className="px-3 py-3">
                          <Chip map={STATUS} k={p.status} />
                        </td>
                        <td className={num}>{p.buys.length}</td>
                        <td className={cx(num, "whitespace-nowrap")}>
                          {usdt(p.boughtUsdt)}
                        </td>
                        <td className={num}>{formatPx(p.avgPrice)}</td>
                        <td className={num}>{hours(heldHours(p))}</td>
                        <td className={num}>
                          <PnlCell p={p} last={last(p)} />
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-b border-line bg-subtle/50">
                          <td />
                          <td colSpan={8} className="px-3 py-2">
                            <Timeline p={p} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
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
    </>
  );
}
