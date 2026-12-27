import {
  DT_MAX_RATING,
  type DtCoinStats,
  type DtOrder,
  type DtSizeRow,
  type DtSizeSetup,
  type DtWatchItem,
} from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, cx, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  coin,
  dtApi,
  formatPx,
  useDtCoinStats,
  useDtMutation,
  useDtPrices,
  useDtSetup,
  useDtWaiting,
  useDtWatchlist,
} from "../api";
import { AutoDialog } from "./AutoDialog";
import { CoinFilter, matchesCoin, NO_COIN_QUERY } from "./CoinFilter";
import { CancelDialog, LimitDialog } from "./LimitDialog";
import {
  fromDraft,
  LEVELS,
  onError,
  RowInputs,
  Section,
  toDraft,
  type Draft,
} from "./setup-parts";
import { CoinChartDialog } from "./chart/CoinChartDialog";
import { CoinProfileDialog } from "./CoinProfileDialog";
import { GlobalSizesDialog } from "./GlobalSizesDialog";
import { PriceHistoryDialog } from "./PriceHistoryDialog";
import { RISK } from "./SignalDialogs";

/**
 * Setup → Coins: every coin of the list (the watchlist, and coins with their own sizes) with your stars under its name
 * (1 to 5; the list opens with the most stars first), its candle chart, its live price, its 24h / 7d / 30d / 90d moves (sortable), its daily
 * history, its measured profile, the switch for the agent's morning analysis, a limit buy at the price now, and its order sizes. A coin
 * without its own sizes uses the global ones (Settings at the top). The box above the table filters it by coin name.
 */

interface Row {
  symbol: string;
  watch: DtWatchItem | null;
  own: DtSizeRow | null;
  price: number | null;
  stats: DtCoinStats | null;
  waiting: DtOrder[];
}

type SortKey =
  | "symbol"
  | "rating"
  | "price"
  | "change24h"
  | "change7d"
  | "change30d"
  | "change90d";
type Sort = { key: SortKey; dir: 1 | -1 };

const sizes = (r: DtSizeRow) =>
  LEVELS.map((k) => r[k].toLocaleString("en-US")).join(" · ");

function Switch({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        on ? "bg-accent" : "bg-line-strong",
      )}
    >
      <span
        className={cx(
          "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
          on ? "translate-x-[18px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

/** A % move, green up / red down; "—" when there is none. */
function Change({ v }: { v: number | null | undefined }) {
  if (v == null) return <span className="text-fg-subtle">—</span>;
  return (
    <span
      className={cx(
        v > 0 ? "text-success-text" : v < 0 ? "text-danger-text" : "",
      )}
    >
      {v > 0 ? "+" : ""}
      {v.toFixed(2)}%
    </span>
  );
}

/**
 * One coin's order sizes, edited straight away: they start at what applies now (its own, else the global ones).
 * Saving gives it its own sizes (unless they are left at the global ones); Use global sizes drops them. Remove takes
 * the coin off the list.
 */
function CoinDialog({
  row,
  setup,
  onClose,
}: {
  row: Row;
  setup: DtSizeSetup;
  onClose: () => void;
}) {
  const global = setup.global.row;
  const [d, setD] = useState<Draft>(toDraft(row.own ?? global));
  const [sure, setSure] = useState(false);
  const parsed = fromDraft(d);
  const same = !!parsed && LEVELS.every((k) => parsed[k] === global[k]);
  const save = useDtMutation(async () => {
    if (!parsed) return;
    // left at the global sizes: no own row (it follows the global ones as they change)
    if (!row.own && same) return;
    await dtApi.putCoin({ symbol: row.symbol, row: parsed });
  });
  const reset = useDtMutation(() => dtApi.removeCoin(row.symbol));
  const remove = useDtMutation(async () => {
    if (row.watch) await dtApi.watchRemove(row.symbol);
    if (row.own) await dtApi.removeCoin(row.symbol);
  });
  const busy = save.isPending || remove.isPending || reset.isPending;
  const name = coin(row.symbol);

  return (
    <Dialog open onClose={onClose}>
      <form
        className="space-y-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined, {
            onSuccess: () => (toast("Saved"), onClose()),
            onError,
          });
        }}
      >
        <div className="pr-8">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            {name} · order size
            <span className={cx("chip", row.own ? "tone-blue" : "tone-gray")}>
              {row.own ? "Own" : "Global"}
            </span>
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            {row.own
              ? `${name} has its own sizes. Without them it uses the global ones (${sizes(global)}).`
              : `${name} uses the global sizes. Change them here to give ${name} its own.`}
          </p>
        </div>

        <section className="space-y-2 rounded-xl border border-line p-4">
          <p className="text-xs font-medium text-fg-muted">
            Default USDT per order, by risk level
          </p>
          <div className="grid grid-cols-4 gap-2">
            {LEVELS.map((k) => (
              <span
                key={k}
                className="text-right text-2xs font-semibold uppercase tracking-wider text-fg-subtle"
              >
                {RISK[k].label}
              </span>
            ))}
            <RowInputs draft={d} onChange={setD} label={name} />
          </div>
          <p className="text-xs text-fg-subtle">
            Only fills the size in when ordering {name}; any amount can be typed
            there. 0 = no default.
          </p>
        </section>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            className={cx(sure && "text-danger-text")}
            onBlur={() => setSure(false)}
            onClick={() =>
              sure
                ? remove.mutate(undefined, {
                    onSuccess: () => (toast(`${name} removed`), onClose()),
                    onError,
                  })
                : setSure(true)
            }
          >
            <Icon name="trash" /> {sure ? "Remove? Click again" : "Remove coin"}
          </Button>
          <span className="flex-1" />
          {row.own && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              title="Drop its own sizes: it follows the global ones"
              onClick={() =>
                reset.mutate(undefined, {
                  onSuccess: () => (
                    toast(`${name} uses the global sizes`),
                    onClose()
                  ),
                  onError,
                })
              }
            >
              Use global sizes
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !parsed}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Sorts by a key: first click descending (biggest first; A→Z for the symbol), then flips, then back to the default
 * (most stars first: the stars have no column of their own).
 */
function SortButton({
  k,
  label,
  sort,
  onSort,
}: {
  k: SortKey;
  label: string;
  sort: Sort;
  onSort: (s: Sort) => void;
}) {
  const on = sort.key === k;
  const first = k === "symbol" ? 1 : -1;
  return (
    <button
      type="button"
      onClick={() =>
        onSort(
          !on
            ? { key: k, dir: first }
            : sort.dir === first
              ? { key: k, dir: -first as 1 | -1 }
              : BY_STARS,
        )
      }
      className={cx(
        "inline-flex items-center gap-1 uppercase tracking-wider hover:text-fg",
        on && "text-fg",
      )}
    >
      {label}
      <span aria-hidden className={cx("text-[9px]", !on && "opacity-30")}>
        {on ? (sort.dir === 1 ? "▲" : "▼") : "▼"}
      </span>
    </button>
  );
}

const BY_STARS: Sort = { key: "rating", dir: -1 };

const ariaSort = (sort: Sort, ...keys: SortKey[]) =>
  !keys.includes(sort.key)
    ? "none"
    : sort.dir === 1
      ? "ascending"
      : "descending";

/** A number column's head. */
function SortHead(p: Parameters<typeof SortButton>[0]) {
  return (
    <th className="text-right" aria-sort={ariaSort(p.sort, p.k)}>
      <SortButton {...p} />
    </th>
  );
}

const value = (r: Row, k: SortKey): string | number | null =>
  k === "symbol"
    ? r.symbol
    : k === "rating"
      ? (r.watch?.rating ?? null)
      : k === "price"
        ? r.price
        : (r.stats?.[k] ?? null);

const STAR = "m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z";

/** Your stars for a coin: click the n-th to give n; click the last one lit again to clear them. */
function Stars({
  value,
  onRate,
  label,
  disabled,
}: {
  value: number;
  onRate: (n: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value;
  return (
    <span
      className="-ml-0.5 mt-0.5 flex w-fit items-center"
      role="group"
      aria-label={`${label}: ${value} of ${DT_MAX_RATING} stars`}
      onMouseLeave={() => setHover(null)}
    >
      {Array.from({ length: DT_MAX_RATING }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          disabled={disabled}
          aria-label={
            value === n ? `Clear the stars` : `${n} star${n > 1 ? "s" : ""}`
          }
          aria-pressed={n <= value}
          title={value === n ? "Click again to clear" : `${n} of ${DT_MAX_RATING}`}
          onMouseEnter={() => setHover(n)}
          onFocus={() => setHover(null)}
          onClick={() => onRate(value === n ? 0 : n)}
          className={cx(
            "rounded p-0.5 transition-colors disabled:opacity-50",
            n > shown
              ? "text-fg-faint"
              : n <= value
                ? "text-amber-400"
                : "text-amber-400/40", // only pointed at, not given yet
          )}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill={n <= shown ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinejoin="round"
            aria-hidden
          >
            <path d={STAR} />
          </svg>
        </button>
      ))}
    </span>
  );
}

/** Sorted by the column; rows without a value go last either way. */
function sorted(rows: Row[], s: Sort): Row[] {
  return [...rows].sort((a, b) => {
    const x = value(a, s.key);
    const y = value(b, s.key);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return (
      (x < y ? -1 : x > y ? 1 : 0) * s.dir || a.symbol.localeCompare(b.symbol)
    );
  });
}

/** Switches Claude off on every coin at once; asks for a second click. */
function StopClaude() {
  const stop = useDtMutation<void>(() => dtApi.autoStop());
  const [sure, setSure] = useState(false);
  return (
    <Button
      size="sm"
      variant="danger"
      disabled={stop.isPending}
      onBlur={() => setSure(false)}
      title="Switches Claude's own trading off on every coin and cancels its waiting buys. What it holds stays, with its take profit."
      onClick={() =>
        sure
          ? stop.mutate(undefined, {
              onSuccess: () => toast("Claude stopped on every coin"),
              onError,
            })
          : setSure(true)
      }
    >
      {sure ? "Stop all coins? Click again" : "Stop Claude everywhere"}
    </Button>
  );
}

export function Coins() {
  const wq = useDtWatchlist();
  const sq = useDtSetup();
  const stats = useDtCoinStats();
  const waiting = useDtWaiting();
  const add = useDtMutation(dtApi.watchAdd);
  const set = useDtMutation(dtApi.watchSet);
  const [sym, setSym] = useState("");
  const [query, setQuery] = useState(NO_COIN_QUERY);
  // opens with the most stars first (A→Z among equals)
  const [sort, setSort] = useState<Sort>(BY_STARS);
  const [open, setOpen] = useState<
    | { kind: "sizes" | "buy" | "history" | "profile" | "chart" | "auto"; symbol: string }
    | { kind: "cancel"; order: DtOrder }
    | { kind: "global" }
    | null
  >(null);
  const symbols = [
    ...new Set([
      ...(wq.data ?? []).map((w) => w.symbol),
      ...(sq.data?.coins ?? []).map((c) => c.symbol),
      // a buy waiting must be there to cancel, also on a coin taken off the list
      ...(waiting.data ?? []).map((o) => o.symbol),
    ]),
  ].sort();
  const prices = useDtPrices(symbols).data;
  const coinIn = sym.trim().toUpperCase().replace(/USDT$/, "");

  if (wq.isLoading || sq.isLoading) return <Loading />;
  if (!wq.data || !sq.data)
    return (
      <Alert>
        Could not load the coins: {errorMessage(wq.error ?? sq.error)}
      </Alert>
    );
  const setup = sq.data;
  const rows: Row[] = sorted(
    symbols.map((symbol) => ({
      symbol,
      watch: wq.data.find((w) => w.symbol === symbol) ?? null,
      own: setup.coins.find((c) => c.symbol === symbol)?.row ?? null,
      price: prices?.[symbol] ?? null,
      stats: stats.data?.find((s) => s.symbol === symbol) ?? null,
      waiting: (waiting.data ?? []).filter((o) => o.symbol === symbol),
    })),
    sort,
  );
  const visible = rows.filter((r) => matchesCoin(r.symbol, query));
  const current =
    open?.kind === "sizes" ? rows.find((r) => r.symbol === open.symbol) : null;

  return (
    <Section
      title="Coins"
      hint="The coins the Swing Trader agent scans every morning (switched on), with your stars, their prices and moves; the list opens with the most stars first. Buy limit places a limit buy at the price you pick; Settings sets a coin's own order sizes."
      action={
        <span className="flex shrink-0 flex-wrap justify-end gap-2">
          {wq.data.some((w) => w.autoTrade) && <StopClaude />}
          <Button
            size="sm"
            title="Order size · global: the default sizes of every coin without its own"
            onClick={() => setOpen({ kind: "global" })}
          >
            <Icon name="settings" /> Settings
          </Button>
        </span>
      }
    >
      {rows.length > 0 && (
        <CoinFilter symbols={symbols} value={query} onChange={setQuery} />
      )}
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-sm">
          <thead className="bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2">
              <th
                className="text-left"
                aria-sort={ariaSort(sort, "symbol")}
              >
                <SortButton
                  k="symbol"
                  label="Symbol"
                  sort={sort}
                  onSort={setSort}
                />
              </th>
              <SortHead k="price" label="Price" sort={sort} onSort={setSort} />
              <SortHead
                k="change24h"
                label="24h"
                sort={sort}
                onSort={setSort}
              />
              <SortHead k="change7d" label="7d" sort={sort} onSort={setSort} />
              <SortHead
                k="change30d"
                label="30d"
                sort={sort}
                onSort={setSort}
              />
              <SortHead
                k="change90d"
                label="90d"
                sort={sort}
                onSort={setSort}
              />
              <th
                className="text-center"
                title="Switched on: the agent analyses it every morning; off: it skips it"
              >
                Analyse
              </th>
              <th
                className="text-center"
                title="Switched on: Claude trades this coin on its own with real money, inside the budget you give it. Off for every coin until you switch it on"
              >
                Claude trades
              </th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.length === 0 && (
              <tr>
                <td
                  colSpan={9}
                  className="px-3 py-4 text-center text-sm text-fg-muted"
                >
                  {rows.length === 0
                    ? "No coins yet: add one below."
                    : `No coin matches "${query.text.trim()}".`}
                </td>
              </tr>
            )}
            {visible.map((r) => (
              <tr
                key={r.symbol}
                className="[&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2.5"
              >
                <td>
                  <span className="flex max-w-[15rem] flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">{coin(r.symbol)}</span>
                    <button
                      type="button"
                      aria-label={`${coin(r.symbol)} chart`}
                      title={`${coin(r.symbol)} candle chart: W1 to M5, your buys, SR channels`}
                      onClick={() =>
                        setOpen({ kind: "chart", symbol: r.symbol })
                      }
                      className="-mx-1 rounded p-1 text-fg-subtle hover:bg-muted hover:text-fg"
                    >
                      <Icon name="candles" className="h-4 w-4" />
                    </button>
                    {r.own && (
                      <span
                        className="chip tone-blue"
                        title={`Own order sizes: ${sizes(r.own)}`}
                      >
                        Own size
                      </span>
                    )}
                    {r.waiting.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => setOpen({ kind: "cancel", order: o })}
                        title={`Limit buy of ${formatPx(o.qty)} ${coin(o.symbol)} waiting${o.source === "exchange" ? " (placed on the exchange)" : ""}: click to cancel`}
                        className="chip tone-sky inline-flex items-center gap-1 tabular-nums hover:opacity-80"
                      >
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                        Limit @ {formatPx(o.price)}
                        <Icon name="x" className="h-3 w-3" />
                      </button>
                    ))}
                  </span>
                  {r.watch && (
                    <Stars
                      value={r.watch.rating}
                      label={`Your rating of ${coin(r.symbol)}`}
                      disabled={set.isPending}
                      onRate={(rating) =>
                        set.mutate({ symbol: r.symbol, rating }, { onError })
                      }
                    />
                  )}
                </td>
                <td className="text-right tabular-nums">{formatPx(r.price)}</td>
                <td className="text-right tabular-nums">
                  <Change v={r.stats?.change24h} />
                </td>
                <td className="text-right tabular-nums">
                  <Change v={r.stats?.change7d} />
                </td>
                <td className="text-right tabular-nums">
                  <Change v={r.stats?.change30d} />
                </td>
                <td className="text-right tabular-nums">
                  <Change v={r.stats?.change90d} />
                </td>
                <td>
                  <span className="flex justify-center">
                    <Switch
                      on={!!r.watch?.enabled}
                      disabled={set.isPending || add.isPending}
                      label={`Analyse ${coin(r.symbol)}`}
                      onChange={(on) =>
                        r.watch
                          ? set.mutate(
                              { symbol: r.symbol, enabled: on },
                              { onError },
                            )
                          : add.mutate(r.symbol, { onError })
                      }
                    />
                  </span>
                </td>
                <td>
                  <span className="flex flex-col items-center gap-0.5">
                    <Switch
                      on={!!r.watch?.autoTrade}
                      disabled={!r.watch}
                      label={`Claude trades ${coin(r.symbol)}`}
                      onChange={() =>
                        setOpen({ kind: "auto", symbol: r.symbol })
                      }
                    />
                    {r.watch?.autoTrade && (
                      <button
                        type="button"
                        className="text-2xs tabular-nums text-fg-muted hover:text-fg hover:underline"
                        title="Change the budget, or switch it off"
                        onClick={() =>
                          setOpen({ kind: "auto", symbol: r.symbol })
                        }
                      >
                        {r.watch.autoBudgetUsdt} USDT
                      </button>
                    )}
                  </span>
                </td>
                <td>
                  <span className="flex items-center justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setOpen({ kind: "buy", symbol: r.symbol })}
                    >
                      Buy limit
                    </Button>
                    <Button
                      size="sm"
                      title={`${coin(r.symbol)}: each day's high and low against its open`}
                      onClick={() =>
                        setOpen({ kind: "history", symbol: r.symbol })
                      }
                    >
                      <Icon name="chart" /> History
                    </Button>
                    <Button
                      size="sm"
                      title={`${coin(r.symbol)}: how far it has gone on falling after a drop, and how it came back`}
                      onClick={() =>
                        setOpen({ kind: "profile", symbol: r.symbol })
                      }
                    >
                      Profile
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${coin(r.symbol)} settings`}
                      title={`${coin(r.symbol)} order sizes`}
                      onClick={() =>
                        setOpen({ kind: "sizes", symbol: r.symbol })
                      }
                    >
                      <Icon name="settings" />
                    </Button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!coinIn) return;
            add.mutate(`${coinIn}USDT`, {
              // the filter is cleared too, or it could hide the coin just added
              onSuccess: () => (
                setSym(""),
                setQuery(NO_COIN_QUERY),
                toast(`${coinIn} added`)
              ),
              onError,
            });
          }}
        >
          <span className="w-48">
            <Input
              value={sym}
              onChange={(e) => setSym(e.target.value)}
              placeholder="Add a coin, e.g. SOL"
              aria-label="Coin to add"
              autoCapitalize="characters"
            />
          </span>
          <Button disabled={!coinIn || add.isPending}>
            <Icon name="plus" /> Add
          </Button>
        </form>
        <p className="text-xs text-fg-subtle">
          Price live from the exchange · moves from Binance, every 5 min
        </p>
      </div>
      {current && (
        <CoinDialog row={current} setup={setup} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "buy" && (
        <LimitDialog symbol={open.symbol} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "cancel" && (
        <CancelDialog o={open.order} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "history" && (
        <PriceHistoryDialog
          symbol={open.symbol}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "auto" && (
        <AutoDialog
          symbol={open.symbol}
          budget={
            rows.find((r) => r.symbol === open.symbol)?.watch?.autoTrade
              ? (rows.find((r) => r.symbol === open.symbol)?.watch
                  ?.autoBudgetUsdt ?? null)
              : null
          }
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "profile" && (
        <CoinProfileDialog
          symbol={open.symbol}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "chart" && (
        <CoinChartDialog
          symbol={open.symbol}
          buyLimit
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "global" && (
        <GlobalSizesDialog onClose={() => setOpen(null)} />
      )}
    </Section>
  );
}
