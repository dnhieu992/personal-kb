import {
  DT_CHART_INTERVALS,
  srChannels,
  type DtCandle,
  type DtChartInterval,
  type DtOrder,
  type SrChannel,
} from "@pkb/contracts";
import {
  createSeriesMarkers,
  LineStyle,
  type IPriceLine,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, cx } from "@/shared/ui/primitives";
import { coin, formatPx, useDtCandles, useDtCoinOrders } from "../../api";
import {
  ChartLegend,
  createCandleChart,
  legendOf,
  toTime,
  type Legend,
} from "../candle-chart";
import { SrChannelSettings, useSrPrefs } from "./SrChannelSettings";
import { SrChannelsPrimitive, type SrColors } from "./sr-channel-primitive";

/**
 * A coin's live candle chart, for anywhere on the page: pass the coin, and optionally the order it was opened from.
 * Timeframes W1 to M5, the coin's buys and sales marked on the candles, the open ones' fill price as a dashed line,
 * and TradingView's SR channel indicator (on / off, its settings kept in this browser).
 */

/** The timeframes as traders write them. */
export const TIMEFRAME_NAME: Record<DtChartInterval, string> = {
  "1w": "W1",
  "1d": "D1",
  "4h": "H4",
  "1h": "H1",
  "30m": "M30",
  "15m": "M15",
  "5m": "M5",
};

/** Bars in view when the chart opens. */
const OPEN_BARS = 120;
const BUY = "#2962ff";
const SELL = "#ff9800";

/** Index of the candle a time falls in (the last one opening at or before it); -1 before the first. */
function candleAt(opens: number[], ms: number): number {
  let lo = 0;
  let hi = opens.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (opens[mid] <= ms) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

interface Mark {
  idx: number;
  side: "buy" | "sell";
  price: number;
  focus: boolean;
}

/** The orders' buys (fills) and sales (exits) on the candles they happened in, oldest first. */
function marksOf(orders: DtOrder[], candles: DtCandle[], focusId?: string): Mark[] {
  const opens = candles.map((c) => c[0]);
  const out: Mark[] = [];
  for (const o of orders) {
    const focus = o.id === focusId;
    if (o.filledAt && o.filledPrice != null) {
      const idx = candleAt(opens, Date.parse(o.filledAt));
      if (idx >= 0) out.push({ idx, side: "buy", price: o.filledPrice, focus });
    }
    if (o.status === "closed" && o.closedAt && o.exitPrice != null) {
      const idx = candleAt(opens, Date.parse(o.closedAt));
      if (idx >= 0) out.push({ idx, side: "sell", price: o.exitPrice, focus });
    }
  }
  return out.sort((a, b) => a.idx - b.idx || (a.side === "buy" ? -1 : 1));
}

function CoinChart({
  candles,
  title,
  days,
  orders,
  focusId,
  channels,
  colors,
}: {
  candles: DtCandle[];
  title: string;
  days: boolean;
  orders: DtOrder[];
  focusId?: string;
  channels: SrChannel[];
  colors: SrColors;
}) {
  const box = useRef<HTMLDivElement>(null);
  const made = useRef<{
    c: ReturnType<typeof createCandleChart>;
    markers: ReturnType<typeof createSeriesMarkers<Time>>;
    sr: SrChannelsPrimitive;
    lines: IPriceLine[];
  } | null>(null);
  // the first view: placed once, then once more when the opened-from order's buy shows up (orders load later)
  const placed = useRef<"no" | "plain" | "focus">("no");
  const [hover, setHover] = useState<Legend | null>(null);

  useEffect(() => {
    const c = createCandleChart(box.current!, { days });
    c.onHover(setHover);
    const sr = new SrChannelsPrimitive();
    c.price.attachPrimitive(sr);
    made.current = { c, markers: createSeriesMarkers(c.price, []), sr, lines: [] };
    placed.current = "no";
    return () => {
      made.current = null;
      c.chart.remove();
    };
  }, [days]);

  const marks = useMemo(() => marksOf(orders, candles, focusId), [orders, candles, focusId]);

  // candles; on the first draw, open on the last bars (and the order it was opened from, if older)
  useEffect(() => {
    const m = made.current;
    if (!m) return;
    m.c.setCandles(candles);
    if (!candles.length) return;
    const focus = marks.find((k) => k.focus && k.side === "buy");
    if (placed.current === "focus" || (placed.current === "plain" && !focus)) return;
    placed.current = focus ? "focus" : "plain";
    const last = candles.length - 1;
    const from = Math.min(last - OPEN_BARS, focus ? focus.idx - 20 : Infinity);
    m.c.chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, from), to: last + 4 });
  }, [candles, marks]);

  // buys and sales; the open positions' fill price
  useEffect(() => {
    const m = made.current;
    if (!m) return;
    m.markers.setMarkers(
      marks.map(
        (k): SeriesMarker<Time> => ({
          time: toTime(candles[k.idx][0]),
          position: k.side === "buy" ? "belowBar" : "aboveBar",
          shape: k.side === "buy" ? "arrowUp" : "arrowDown",
          color: k.side === "buy" ? BUY : SELL,
          size: k.focus ? 1.6 : 1,
          text: k.focus || marks.length <= 12 ? `${k.side === "buy" ? "B" : "S"} ${formatPx(k.price)}` : k.side === "buy" ? "B" : "S",
        }),
      ),
    );
    for (const l of m.lines) m.c.price.removePriceLine(l);
    m.lines = orders
      .filter((o) => o.status === "open" && o.filledPrice != null)
      .map((o) =>
        m.c.price.createPriceLine({
          price: o.filledPrice!,
          color: BUY,
          lineWidth: o.id === focusId ? 2 : 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "Buy",
        }),
      );
  }, [marks, orders, candles, focusId]);

  useEffect(() => {
    made.current?.sr.set(channels, colors);
  }, [channels, colors]);

  return (
    <>
      <div ref={box} className="absolute inset-0" />
      <ChartLegend title={title} legend={hover ?? legendOf(candles[candles.length - 1])} />
    </>
  );
}

const KIND_LABEL = { resistance: "Resistance", support: "Support", inside: "In channel" } as const;

/** A coin's chart dialog. `orderId`: the order it was opened from, its buy marked larger and kept in view. */
export function CoinChartDialog({
  symbol,
  orderId,
  initialInterval = "1d",
  onClose,
}: {
  symbol: string;
  orderId?: string;
  initialInterval?: DtChartInterval;
  onClose: () => void;
}) {
  const [interval, setTimeframe] = useState<DtChartInterval>(initialInterval);
  const [prefs, setPrefs] = useSrPrefs();
  const [settings, setSettings] = useState(false);
  const q = useDtCandles(symbol, interval);
  const orders = useDtCoinOrders(symbol);
  const candles = useMemo(() => q.data ?? [], [q.data]);
  const channels = useMemo(
    () =>
      prefs.on
        ? srChannels(
            candles.map((r) => ({ o: r[1], h: r[2], l: r[3], c: r[4] })),
            prefs.opts,
          )
        : [],
    [candles, prefs.on, prefs.opts],
  );
  const orderRows = useMemo(() => orders.data?.items ?? [], [orders.data]);

  return (
    <Dialog open onClose={onClose} full>
      <div className="flex h-full min-h-0 flex-col gap-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="text-base font-semibold">{coin(symbol)} · chart</h2>
          <div role="group" aria-label="Timeframe" className="inline-flex rounded-lg border border-line p-0.5">
            {DT_CHART_INTERVALS.map((i) => (
              <button
                key={i}
                type="button"
                aria-pressed={i === interval}
                onClick={() => setTimeframe(i)}
                className={cx(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  i === interval ? "bg-accent text-accent-fg" : "text-fg-muted hover:bg-subtle hover:text-fg",
                )}
              >
                {TIMEFRAME_NAME[i]}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center overflow-hidden rounded-lg border border-line text-xs">
            <button
              type="button"
              aria-pressed={prefs.on}
              onClick={() => setPrefs({ ...prefs, on: !prefs.on })}
              title={prefs.on ? "Hide the SR channels" : "Show the SR channels"}
              className={cx(
                "px-2.5 py-1.5 font-medium transition-colors",
                prefs.on ? "bg-accent-soft text-accent-text" : "text-fg-muted hover:bg-subtle hover:text-fg",
              )}
            >
              SR channel
            </button>
            <button
              type="button"
              onClick={() => setSettings((s) => !s)}
              aria-label="SR channel settings"
              title="Settings"
              className="border-l border-line px-2 py-1.5 text-fg-subtle hover:bg-subtle hover:text-fg"
            >
              <Icon name="settings" className="h-3.5 w-3.5" />
            </button>
          </div>
          <span className="flex-1" />
          <Button size="sm" onClick={onClose} title="Close the chart (Esc)">
            <Icon name="x" className="h-4 w-4" /> Close
          </Button>
        </div>
        <div className="relative min-h-[260px] w-full flex-1 overflow-hidden rounded-md border border-line">
          {candles.length ? (
            <CoinChart
              key={`${symbol} ${interval}`}
              candles={candles}
              title={`${symbol} · ${TIMEFRAME_NAME[interval]} · Binance`}
              days={interval === "1d" || interval === "1w"}
              orders={orderRows}
              focusId={orderId}
              channels={channels}
              colors={prefs.colors}
            />
          ) : q.error ? (
            <div className="p-4">
              <Alert>Could not load the chart: {errorMessage(q.error)}</Alert>
            </div>
          ) : q.data ? (
            <p className="py-10 text-center text-sm text-fg-muted">Binance has no candles for this coin.</p>
          ) : (
            <Loading />
          )}
          {settings && (
            <SrChannelSettings value={prefs} onSave={setPrefs} onClose={() => setSettings(false)} />
          )}
        </div>
        {prefs.on && candles.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
            {channels.length ? (
              channels.map((ch) => (
                <span key={`${ch.lo}-${ch.hi}`} className="inline-flex items-center gap-1.5" title={`Strength ${ch.strength}`}>
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: prefs.colors[ch.kind] }} />
                  <span className="text-fg-muted">{KIND_LABEL[ch.kind]}</span>
                  {ch.lo === ch.hi ? formatPx(ch.hi) : `${formatPx(ch.lo)} – ${formatPx(ch.hi)}`}
                </span>
              ))
            ) : (
              <span className="text-fg-subtle">No SR channel strong enough in this timeframe.</span>
            )}
          </div>
        )}
        <p className="text-xs leading-relaxed text-fg-subtle">
          <span style={{ color: BUY }}>▲ B</span> your buys · <span style={{ color: SELL }}>▼ S</span> sales · dashed
          line: an open position&apos;s fill · Vietnam time, the last candle live · drag to pan, scroll or pinch to zoom
        </p>
        {orders.error && <Alert>Could not load your orders of this coin: {errorMessage(orders.error)}</Alert>}
      </div>
    </Dialog>
  );
}
