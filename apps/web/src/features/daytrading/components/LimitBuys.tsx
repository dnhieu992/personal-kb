import { DT_RISKS, type DtOrder, type DtRisk } from "@pkb/contracts";
import { type FormEvent, useEffect, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, cx, Input, Select } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  ago,
  capFor,
  coin,
  dtApi,
  formatPx,
  useDtExchange,
  useDtMutation,
  useDtPrices,
  useDtSetup,
  useDtWaiting,
  useDtWatchlist,
  usdt,
  vnTime,
} from "../api";
import { PriceSlider, sig } from "./PriceSlider";
import { Section } from "./setup-parts";
import { RISK } from "./SignalDialogs";
import { Stat } from "./Stat";

/** Steps of the limit buy slider: % below the price when the coin was picked. */
const MARKS = [-10, -7, -5, -2, -1];
/** where the price box starts: a little under the price now (a limit at it would buy straight away) */
const START = -1;
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

/**
 * A limit buy placed by hand, with no signal. Top to bottom: the coin, what the account has, the price (typed, or
 * picked on a slider of % below the price now), then the size (by risk level, up to its cap and the room left under
 * the open-orders maximum). GTC on the exchange; TP and SL are set in Order history once it fills.
 */
function LimitDialog({
  symbols,
  onClose,
}: {
  symbols: string[];
  onClose: () => void;
}) {
  const setup = useDtSetup();
  const exchange = useDtExchange();
  const place = useDtMutation(dtApi.limitBuy);
  const [symbol, setSymbol] = useState(symbols[0] ?? "");
  const last = useDtPrices(symbol ? [symbol] : []).data?.[symbol];
  // the slider counts from the price when the coin was picked (not the live one, so a level stays put)
  const [base, setBase] = useState<number | null>(null);
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const [risk, setRisk] = useState<DtRisk | null>(null);
  const [size, setSize] = useState<string | null>(null);

  useEffect(() => {
    if (last == null || base != null) return;
    setBase(last);
    setValue((v) => v || String(sig(last * (1 + START / 100))));
  }, [last, base]);

  const pickCoin = (s: string) => {
    setSymbol(s);
    setBase(null);
    setValue("");
    setTouched(false);
    setSize(null);
  };

  const caps = Object.fromEntries(
    DT_RISKS.map((k) => [k, capFor(setup.data, symbol, k)]),
  ) as Record<DtRisk, number | null>;
  // starts at the first risk level orders are on for
  const level = risk ?? DT_RISKS.find((k) => (caps[k] ?? 0) > 0) ?? "safe";
  const cap = caps[level];
  const own = !!setup.data?.coins.some((c) => c.symbol === symbol);
  const room =
    setup.data && exchange.data
      ? Math.max(0, setup.data.global.maxOpenUsdt - exchange.data.openUsdt)
      : null;
  const suggested =
    cap != null && cap > 0
      ? room != null
        ? Math.min(cap, Math.floor(room * 100) / 100)
        : cap
      : null;
  const sizeShown = size ?? (suggested != null ? String(suggested) : "");
  const sizeN = Number(sizeShown) || 0;

  const n = Number(value);
  const away = base && n > 0 ? sig(((n - base) / base) * 100) : null;
  const below = last != null && n > 0 ? ((n - last) / last) * 100 : null;
  const qty = n > 0 && sizeN > 0 ? sizeN / n : null;
  const configured = exchange.data?.configured !== false;

  const problem = !symbol
    ? "Pick a coin."
    : !(n > 0)
      ? "Enter a price."
      : cap === 0
        ? `Orders are off for ${RISK[level].label.toLowerCase()} on ${coin(symbol)} (its size is 0 in the setup).`
        : !(sizeN > 0)
          ? "Enter a size."
          : cap != null && sizeN > cap
            ? `${usdt(sizeN)} is above the ${usdt(cap)} cap for ${RISK[level].label.toLowerCase()}.`
            : room != null && sizeN > room
              ? `Only ${usdt(room)} left under the open-orders maximum.`
              : null;
  const atOnce = !problem && last != null && n >= last;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    place.mutate(
      { symbol, price: n, risk: level, sizeUsdt: sizeN },
      {
        onSuccess: (o) => {
          toast(
            `Limit buy placed: ${formatPx(o.qty)} ${coin(o.symbol)} @ ${formatPx(o.price)}`,
          );
          onClose();
        },
        onError: (err) => toast(errorMessage(err), "error"),
      },
    );
  };

  return (
    <Dialog open onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <div className="space-y-3">
          <div>
            <h2 className="flex items-center gap-2 pr-8 text-base font-semibold">
              <span className="h-2 w-2 rounded-full bg-accent" />
              Limit buy{symbol && ` · ${coin(symbol)}`}
            </h2>
            <p className="mt-1 text-xs text-fg-muted">
              A GTC limit buy on{" "}
              {exchange.data?.exchange === "bingx" ? "BingX" : "the exchange"}
              {exchange.data?.testnet ? " (testnet)" : ""}: it waits on the book
              until the price comes down to it, or you cancel it. Set TP and SL
              in Order history once it fills.
            </p>
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="text-fg-muted">Coin</span>
            <Select
              value={symbol}
              onChange={(e) => pickCoin(e.target.value)}
              aria-label="Coin"
              className="w-40"
            >
              {symbols.map((s) => (
                <option key={s} value={s}>
                  {coin(s)}
                </option>
              ))}
            </Select>
          </label>
          <dl className="grid grid-cols-3 gap-3 rounded-lg bg-subtle px-3 py-2.5">
            <Stat label="USDT free">
              {usdt(exchange.data?.usdtFree ?? null)}
            </Stat>
            <Stat label="Room left">
              <span title="Most USDT in open orders (Setup), less what is in open orders now">
                {usdt(room)}
              </span>
            </Stat>
            <Stat label="Now">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
                {formatPx(last ?? null)}
              </span>
            </Stat>
          </dl>
        </div>

        {!configured && (
          <Alert>
            The exchange is not connected: set its API keys on the server.
          </Alert>
        )}

        <section className="space-y-3 rounded-xl border border-line p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-muted">Buy at</span>
            {away != null &&
              (away < 0 ? (
                <span className="chip tone-blue tabular-nums">{pct(away)}</span>
              ) : (
                <span className="chip tone-gray">
                  {away === 0 ? "At the price" : "Above the price"}
                </span>
              ))}
          </div>
          <div className="relative">
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              aria-label="Limit price"
              className="pr-14 text-base tabular-nums"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setTouched(true);
              }}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-fg-subtle">
              USDT
            </span>
          </div>
          <PriceSlider
            marks={MARKS}
            value={away}
            active={away != null && away < 0}
            onPick={(m) => {
              if (!base) return;
              setValue(String(sig(base * (1 + m / 100))));
              setTouched(true);
            }}
            disabled={!base}
            label="Limit price, % below the price now"
            tone="accent"
            fill="end"
          />
          <div className="flex items-center justify-between border-t border-line pt-3 text-xs">
            <span className="text-fg-muted">
              {below == null
                ? "—"
                : below < 0
                  ? `${pct(below)} from the price now`
                  : "At or above the price now"}
            </span>
            <span className="font-semibold tabular-nums">
              {qty == null ? "—" : `≈ ${formatPx(qty)} ${coin(symbol)}`}
            </span>
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-line p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-muted">Size</span>
            <span className="text-xs text-fg-subtle tabular-nums">
              Cap {usdt(cap)} · {own ? `${coin(symbol)} setup` : "global setup"}
            </span>
          </div>
          <div
            className="grid grid-cols-4 rounded-lg border border-line bg-surface p-0.5"
            role="group"
            aria-label="Risk level"
          >
            {DT_RISKS.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={level === k}
                onClick={() => {
                  setRisk(k);
                  setSize(null);
                }}
                className={cx(
                  "rounded-md px-2 py-1 text-[13px]",
                  level === k
                    ? "bg-accent-soft font-medium text-accent-text"
                    : "text-fg-muted hover:text-fg",
                  caps[k] === 0 && "line-through opacity-60",
                )}
                title={`Cap ${usdt(caps[k])}`}
              >
                {RISK[k].label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              aria-label="Size in USDT"
              className="pr-14 tabular-nums"
              value={sizeShown}
              onChange={(e) => setSize(e.target.value)}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-fg-subtle">
              USDT
            </span>
          </div>
        </section>

        <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-xs">
            {problem && (touched || n > 0) ? (
              <span className="text-danger-text">{problem}</span>
            ) : atOnce ? (
              <span className="text-warning-text">
                At or above the price now: it buys straight away.
              </span>
            ) : !touched ? (
              <span className="text-fg-muted">
                Starts {Math.abs(START)}% under {formatPx(base)}: pick a % or
                type a price.
              </span>
            ) : null}
          </p>
          <div className="flex shrink-0 items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={place.isPending || !!problem || !configured}
            >
              {place.isPending
                ? "Placing…"
                : `Place ${sizeN > 0 ? usdt(sizeN) : ""} buy`}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

/** Asks before cancelling a waiting limit buy on the exchange. */
function CancelDialog({ o, onClose }: { o: DtOrder; onClose: () => void }) {
  const close = useDtMutation(dtApi.close);
  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-3 p-5">
        <h2 className="pr-8 text-base font-semibold">
          Cancel the {coin(o.symbol)} limit buy?
        </h2>
        <p className="text-sm text-fg-muted">
          The buy of {formatPx(o.qty)} {coin(o.symbol)} at {formatPx(o.price)}{" "}
          is cancelled on the exchange (anything already filled is sold at
          market).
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
                onSuccess: () => {
                  toast("Limit buy cancelled");
                  onClose();
                },
                onError: (e) => toast(errorMessage(e), "error"),
              })
            }
          >
            Cancel buy
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Placed on the exchange by hand (synced in), or here. */
const FROM = {
  app: { label: "Setup", tone: "tone-blue" },
  exchange: { label: "Exchange", tone: "tone-amber" },
};

/**
 * Setup → Limit buys: place a limit buy for a coin without a signal, and the ones waiting to fill that no signal
 * shows (placed here, or by hand on the exchange), each with its live distance to the price and a Cancel.
 */
export function LimitBuys({ symbols }: { symbols: string[] }) {
  const q = useDtWaiting();
  const rows = q.data ?? [];
  const prices = useDtPrices(rows.map((o) => o.symbol)).data;
  const [open, setOpen] = useState(false);
  const [cancel, setCancel] = useState<DtOrder | null>(null);

  return (
    <Section
      title="Limit buys"
      hint="A limit buy for any coin of the list, without a signal: it waits on the exchange until it fills, then shows in Order history for TP and SL."
      action={
        <Button
          variant="primary"
          size="sm"
          disabled={symbols.length === 0}
          title={symbols.length === 0 ? "Add a coin below first" : undefined}
          onClick={() => setOpen(true)}
          className="shrink-0"
        >
          <Icon name="plus" /> Limit buy
        </Button>
      }
    >
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <Alert>Could not load the limit buys: {errorMessage(q.error)}</Alert>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-sm text-fg-muted">
          No limit buys waiting.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2">
                <th className="text-left">Coin</th>
                <th className="text-right">Buy at</th>
                <th className="text-right">Now</th>
                <th className="text-right">Size</th>
                <th className="text-left">Placed</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((o) => {
                const last = prices?.[o.symbol];
                const gap =
                  last != null ? ((o.price - last) / last) * 100 : null;
                return (
                  <tr
                    key={o.id}
                    className="[&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2.5"
                  >
                    <td>
                      <span className="flex items-center gap-2">
                        <span className="font-semibold">{coin(o.symbol)}</span>
                        <span className={cx("chip", FROM[o.source].tone)}>
                          {FROM[o.source].label}
                        </span>
                        {o.error && (
                          <span className="text-danger-text" title={o.error}>
                            <Icon name="alert" className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="text-right tabular-nums">
                      {formatPx(o.price)}
                    </td>
                    <td className="text-right tabular-nums">
                      <span className="inline-flex flex-col items-end">
                        <span>{formatPx(last ?? null)}</span>
                        {gap != null && (
                          <span
                            className="text-2xs text-fg-subtle"
                            title="How far the price has to fall to fill it"
                          >
                            {pct(gap)}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="text-right tabular-nums">
                      {usdt(o.sizeUsdt)}
                    </td>
                    <td className="text-fg-muted" title={vnTime(o.createdAt)}>
                      {ago(o.createdAt)}
                    </td>
                    <td className="text-right">
                      <Button size="sm" onClick={() => setCancel(o)}>
                        Cancel
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && <LimitDialog symbols={symbols} onClose={() => setOpen(false)} />}
      {cancel && <CancelDialog o={cancel} onClose={() => setCancel(null)} />}
    </Section>
  );
}
