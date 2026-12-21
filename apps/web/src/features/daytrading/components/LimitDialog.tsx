import { DT_RISKS, type DtOrder, type DtRisk } from "@pkb/contracts";
import { type FormEvent, useEffect, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert } from "@/shared/ui/kit";
import { Button, cx, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  capFor,
  coin,
  dtApi,
  formatPx,
  useDtExchange,
  useDtMutation,
  useDtPrices,
  useDtSetup,
  usdt,
} from "../api";
import { PriceSlider, sig } from "./PriceSlider";
import { RISK } from "./SignalDialogs";
import { Stat } from "./Stat";

/** Steps of the limit buy slider: % below the price when the coin was picked. */
const MARKS = [-10, -7, -5, -2, -1];
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

/**
 * A limit buy for one coin, placed by hand with no signal (Setup → Buy limit). Top to bottom: what the account has,
 * the price (starts at the price now; typed, or picked on a slider of % below it), then the size (by risk level, up
 * to its cap and the room left under the open-orders maximum for this coin). GTC on the exchange; TP and SL are set in Order
 * history once it fills.
 */
export function LimitDialog({
  symbol,
  onClose,
}: {
  symbol: string;
  onClose: () => void;
}) {
  const setup = useDtSetup();
  const exchange = useDtExchange();
  const place = useDtMutation(dtApi.limitBuy);
  const last = useDtPrices(symbol ? [symbol] : []).data?.[symbol];
  // the slider counts from the price when the dialog opened (not the live one, so a level stays put)
  const [base, setBase] = useState<number | null>(null);
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const [risk, setRisk] = useState<DtRisk | null>(null);
  const [size, setSize] = useState<string | null>(null);

  useEffect(() => {
    if (last == null || base != null) return;
    setBase(last);
    setValue((v) => v || String(last));
  }, [last, base]);

  const caps = Object.fromEntries(
    DT_RISKS.map((k) => [k, capFor(setup.data, symbol, k)]),
  ) as Record<DtRisk, number | null>;
  // starts at the first risk level orders are on for
  const level = risk ?? DT_RISKS.find((k) => (caps[k] ?? 0) > 0) ?? "safe";
  const cap = caps[level];
  const own = !!setup.data?.coins.some((c) => c.symbol === symbol);
  const room =
    setup.data && exchange.data
      ? Math.max(0, setup.data.global.maxOpenUsdt -
            (exchange.data.openBySymbol?.[symbol] ?? 0),
        )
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
              ? `Only ${usdt(room)} left under the open-orders maximum for ${coin(symbol)}.`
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
          <dl className="grid grid-cols-3 gap-3 rounded-lg bg-subtle px-3 py-2.5">
            <Stat label="USDT free">
              {usdt(exchange.data?.usdtFree ?? null)}
            </Stat>
            <Stat label="Room left">
              <span title="Most USDT in open orders per coin (Setup), less what is in this coin's open orders now">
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
            ) : !touched ? (
              <span className="text-fg-muted">
                Starts at the price now ({formatPx(base)}): pick a % below it or
                type a price.
              </span>
            ) : atOnce ? (
              <span className="text-warning-text">
                At or above the price now: it buys straight away.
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
export function CancelDialog({
  o,
  onClose,
}: {
  o: DtOrder;
  onClose: () => void;
}) {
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
