import {
  DT_CHART_INTERVALS,
  rsiStudy,
  srChannels,
  utBotStudy,
  volumeStudy,
  type DtCandle,
  type DtChartInterval,
  type DtOrder,
  type IndBar,
  type RsiStudy,
  type SrChannel,
  type UtBotStudy,
  type VolumeStudy,
} from "@pkb/contracts";
import {
  createSeriesMarkers,
  LineSeries,
  LineStyle,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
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
  CHART,
  ChartLegend,
  createCandleChart,
  legendOf,
  DOWN_TEXT,
  ink,
  toTime,
  UP_TEXT,
  type Legend,
} from "../candle-chart";
import { LimitDialog } from "../LimitDialog";
import { sig } from "../PriceSlider";
import { isNarrow, lastMove, markText, openRange } from "./chart-view";
import { ExtremesPrimitive } from "./extremes-primitive";
import { IndicatorPanes } from "./indicator-panes";
import {
  RsiSettings,
  useRsiPrefs,
  useUtBotPrefs,
  useVolumePrefs,
  UtBotSettings,
  VolumeSettings,
  type RsiPrefs,
  type UtBotPrefs,
  type VolumePrefs,
} from "./IndicatorSettings";
import { SrChannelSettings, useSrPrefs } from "./SrChannelSettings";
import { SrChannelsPrimitive, type SrColors } from "./sr-channel-primitive";

/**
 * A coin's live candle chart, for anywhere on the page: pass the coin, and optionally the order it was opened from.
 * Timeframes W1 to M5, the coin's buys and sales marked on the candles, the open ones' fill price as a dashed line,
 * TradingView's SR channel and UT Bot indicators on the candles, and Volume and RSI panes under them (each on / off, their
 * settings kept in this browser). With `buyLimit`, a + follows
 * the mouse up and down the chart: clicking it opens a limit buy at the price under the mouse.
 * Always light, whatever the page's theme. On a phone it is laid out like Binance's app: the price large on top, the
 * timeframes as plain words, the chart from edge to edge, the indicators under it.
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

const BUY = "#2962ff";
const SELL = "#ff9800";
const TP = "#089981";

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
  /** a sale at the take profit */
  tp: boolean;
}

/** The orders' buys (fills) and sales (exits) on the candles they happened in, oldest first. */
function marksOf(orders: DtOrder[], candles: DtCandle[], focusId?: string): Mark[] {
  const opens = candles.map((c) => c[0]);
  const out: Mark[] = [];
  for (const o of orders) {
    const focus = o.id === focusId;
    if (o.filledAt && o.filledPrice != null) {
      const idx = candleAt(opens, Date.parse(o.filledAt));
      if (idx >= 0) out.push({ idx, side: "buy", price: o.filledPrice, focus, tp: false });
    }
    if (o.status === "closed" && o.closedAt && o.exitPrice != null) {
      const idx = candleAt(opens, Date.parse(o.closedAt));
      if (idx >= 0) out.push({ idx, side: "sell", price: o.exitPrice, focus, tp: o.closeReason === "tp" });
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
  volume,
  rsi,
  ut,
  onPick,
}: {
  candles: DtCandle[];
  /** over the candles on a wide screen (a phone has it above the chart) */
  title: string;
  days: boolean;
  orders: DtOrder[];
  focusId?: string;
  channels: SrChannel[];
  colors: SrColors;
  volume: { prefs: VolumePrefs; study: VolumeStudy };
  rsi: { prefs: RsiPrefs; study: RsiStudy };
  ut: { prefs: UtBotPrefs; study: UtBotStudy };
  /** Set: a + at the mouse's height picks that price. */
  onPick?: (price: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const made = useRef<{
    c: ReturnType<typeof createCandleChart>;
    markers: ReturnType<typeof createSeriesMarkers<Time>>;
    sr: SrChannelsPrimitive;
    ends: ExtremesPrimitive;
    /** a phone's chart: fewer words on the candles */
    narrow: boolean;
    stop: ISeriesApi<"Line">;
    panes: IndicatorPanes;
    lines: IPriceLine[];
  } | null>(null);
  // the hovered bar, for the panes' legends; where each pane starts
  const [at, setAt] = useState<number | null>(null);
  const [tops, setTops] = useState<{ volume?: number; rsi?: number }>({});
  const byTime = useRef(new Map<number, number>());
  // the first view: placed once, then once more when the opened-from order's buy shows up (orders load later)
  const placed = useRef<"no" | "plain" | "focus">("no");
  const [hover, setHover] = useState<Legend | null>(null);
  const [narrow, setNarrow] = useState(false);
  // the + at the mouse's height, at the right edge of the candles, and the price there
  const [plus, setPlus] = useState<{ x: number; y: number; price: number } | null>(null);

  const track = (e: React.MouseEvent) => {
    const m = made.current;
    if (!m || !onPick) return;
    const r = box.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const pane = m.c.chart.paneSize();
    const price = m.c.price.coordinateToPrice(y);
    if (x < 0 || x > pane.width || y < 0 || y > pane.height || price == null || price <= 0) return setPlus(null);
    setPlus({ x: pane.width, y, price: sig(price) });
  };

  useEffect(() => {
    const narrow = isNarrow(box.current!.clientWidth);
    setNarrow(narrow);
    const c = createCandleChart(box.current!, { days, volume: false });
    c.onHover(setHover);
    c.chart.subscribeCrosshairMove((p: MouseEventParams<Time>) =>
      setAt(p.time == null ? null : (byTime.current.get(p.time as number) ?? null)),
    );
    const sr = new SrChannelsPrimitive();
    c.price.attachPrimitive(sr);
    const ends = new ExtremesPrimitive(CHART.text);
    c.price.attachPrimitive(ends);
    // UT Bot's trailing stop, on the candles
    const stop = c.chart.addSeries(LineSeries, {
      lineWidth: narrow ? 1 : 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const panes = new IndicatorPanes(c.chart, narrow);
    made.current = { c, markers: createSeriesMarkers(c.price, []), sr, ends, narrow, stop, panes, lines: [] };
    placed.current = "no";
    // the panes' legends follow the panes when the window is resized
    const ro = new ResizeObserver(() => requestAnimationFrame(() => made.current && setTops(made.current.panes.tops())));
    ro.observe(box.current!);
    return () => {
      ro.disconnect();
      made.current = null;
      c.chart.remove();
    };
  }, [days]);

  useEffect(() => {
    byTime.current = new Map(candles.map((r, i) => [toTime(r[0]) as number, i]));
  }, [candles]);

  // the Volume and RSI panes
  useEffect(() => {
    const m = made.current;
    if (!m) return;
    m.panes.layout(volume.prefs.on, rsi.prefs.on);
    m.panes.setVolume(candles, volume.study, volume.prefs);
    m.panes.setRsi(candles, rsi.study, rsi.prefs);
    const id = requestAnimationFrame(() => made.current && setTops(made.current.panes.tops()));
    return () => cancelAnimationFrame(id);
  }, [candles, volume, rsi]);

  const marks = useMemo(() => marksOf(orders, candles, focusId), [orders, candles, focusId]);

  // candles; on the first draw, open on the last bars (and the order it was opened from, if older)
  useEffect(() => {
    const m = made.current;
    if (!m) return;
    m.c.setCandles(candles);
    m.ends.set(candles);
    if (!candles.length) return;
    const focus = marks.find((k) => k.focus && k.side === "buy");
    if (placed.current === "focus" || (placed.current === "plain" && !focus)) return;
    placed.current = focus ? "focus" : "plain";
    m.c.chart.timeScale().setVisibleLogicalRange(
      openRange({ count: candles.length, width: m.c.chart.paneSize().width, focusIdx: focus?.idx }),
    );
  }, [candles, marks]);

  useEffect(() => {
    const { prefs, study } = ut;
    made.current?.stop.setData(
      prefs.on
        ? candles.flatMap((r, i) => {
            const value = study.stop[i];
            return value == null ? [] : [{ time: toTime(r[0]), value, color: study.up[i] ? prefs.colors.up : prefs.colors.down }];
          })
        : [],
    );
  }, [candles, ut]);

  // buys and sales, UT Bot's signals; the open positions' fill price
  useEffect(() => {
    const m = made.current;
    if (!m) return;
    const signals = ut.prefs.on && ut.prefs.labels ? ut.study.signals : [];
    m.markers.setMarkers([
      ...signals.map(
        (s): SeriesMarker<Time> => ({
          time: toTime(candles[s.idx][0]),
          position: s.side === "buy" ? "belowBar" : "aboveBar",
          shape: "square",
          color: s.side === "buy" ? ut.prefs.colors.up : ut.prefs.colors.down,
          size: 0.6,
          text: m.narrow ? "UT" : s.side === "buy" ? "UT Buy" : "UT Sell",
        }),
      ),
      ...marks.map(
        (k): SeriesMarker<Time> => ({
          time: toTime(candles[k.idx][0]),
          position: k.side === "buy" ? "belowBar" : "aboveBar",
          shape: k.side === "buy" ? "arrowUp" : "arrowDown",
          color: k.side === "buy" ? BUY : k.tp ? TP : SELL,
          size: k.focus ? 1.6 : 1,
          text: markText({
            tag: k.side === "buy" ? "B" : k.tp ? "TP" : "S",
            price: k.price,
            focus: k.focus,
            marks: marks.length,
            narrow: m.narrow,
          }),
        }),
      ),
    ].sort((a, b) => (a.time as number) - (b.time as number)));
    for (const l of m.lines) m.c.price.removePriceLine(l);
    // each open position: its fill, and its take profit when one is set
    m.lines = orders
      .filter((o) => o.status === "open" && o.filledPrice != null)
      .flatMap((o) => {
        const width = o.id === focusId ? 2 : 1;
        const buy = m.c.price.createPriceLine({
          price: o.filledPrice!,
          color: BUY,
          lineWidth: width,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "Buy",
        });
        if (o.tp == null) return [buy];
        const pct = ((o.tp - o.filledPrice!) / o.filledPrice!) * 100;
        return [
          buy,
          m.c.price.createPriceLine({
            price: o.tp,
            color: TP,
            lineWidth: width,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: m.narrow ? "TP" : `TP ${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`,
          }),
        ];
      });
  }, [marks, orders, candles, focusId, ut]);

  useEffect(() => {
    made.current?.sr.set(channels, colors);
  }, [channels, colors]);

  return (
    <div className="absolute inset-0" onMouseMove={track} onMouseLeave={() => setPlus(null)}>
      <div ref={box} className="absolute inset-0" />
      <ChartLegend title={narrow ? undefined : title} legend={hover ?? legendOf(candles[candles.length - 1])} volume={!volume.prefs.on}>
        {ut.prefs.on &&
          (() => {
            const i = at ?? candles.length - 1;
            const up = ut.study.up[i];
            const stop = ut.study.stop[i];
            return (
              <>
                <span className="font-semibold">
                  UT Bot {ut.prefs.opts.key} {ut.prefs.opts.atrLength}
                </span>
                {stop != null && (
                  <span style={{ color: ink(up ? ut.prefs.colors.up : ut.prefs.colors.down) }}>
                    {up ? "Up" : "Down"} · stop {formatPx(stop)}
                  </span>
                )}
              </>
            );
          })()}
      </ChartLegend>
      {volume.prefs.on && (
        <PaneLegend top={tops.volume}>
          {(() => {
            const i = at ?? candles.length - 1;
            const a = volume.study.avg[i];
            return (
              <>
                <span className="font-semibold">
                  Volume {volume.prefs.opts.length} {volume.prefs.opts.maType === "ema" ? "EMA" : "SMA"}
                </span>
                <span style={{ color: volume.study.up[i] ? UP_TEXT : DOWN_TEXT }}>{COMPACT.format(candles[i][5])}</span>
                <span style={{ color: ink(volume.prefs.levelColor) }}>avg {a == null ? "—" : COMPACT.format(a)}</span>
                {a != null && a > 0 && <span className="text-fg-muted">{(candles[i][5] / a).toFixed(2)}×</span>}
              </>
            );
          })()}
        </PaneLegend>
      )}
      {rsi.prefs.on && (
        <PaneLegend top={tops.rsi}>
          {(() => {
            const i = at ?? candles.length - 1;
            const o = rsi.prefs.opts;
            return (
              <>
                <span className="font-semibold">
                  RSI {o.length} {o.source}
                </span>
                <span style={{ color: ink(rsi.prefs.colors.rsi) }}>{f2(rsi.study.rsi[i])}</span>
                {o.maType !== "none" && <span style={{ color: ink(rsi.prefs.colors.ma) }}>{f2(rsi.study.ma[i])}</span>}
                {o.maType === "sma-bb" && (
                  <span style={{ color: ink(rsi.prefs.colors.bands) }}>
                    {f2(rsi.study.upper[i])} {f2(rsi.study.lower[i])}
                  </span>
                )}
              </>
            );
          })()}
        </PaneLegend>
      )}
      {onPick && plus && (
        <button
          type="button"
          // the + stays put while the mouse is on it
          onMouseMove={(e) => e.stopPropagation()}
          onClick={() => onPick(plus.price)}
          aria-label={`Buy limit at ${formatPx(plus.price)}`}
          className="group absolute z-10 flex -translate-x-full -translate-y-1/2 items-center gap-1.5 pr-1"
          style={{ left: plus.x, top: plus.y }}
        >
          <span className="hidden whitespace-nowrap rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-fg shadow group-hover:inline">
            Buy limit @ {formatPx(plus.price)}
          </span>
          <span className="flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface text-fg-muted shadow-sm group-hover:border-accent group-hover:bg-accent group-hover:text-accent-fg">
            <Icon name="plus" className="h-3 w-3" />
          </span>
        </button>
      )}
    </div>
  );
}

const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const f2 = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2));

/** An indicator pane's name, inputs and values at the hovered (or last) bar, over its top left corner. */
function PaneLegend({ top, children }: { top: number | undefined; children: React.ReactNode }) {
  if (top == null) return null;
  return (
    <div
      className="pointer-events-none absolute left-1 z-10 flex max-w-[calc(100%-5.5rem)] flex-wrap items-baseline gap-x-2 rounded bg-surface/75 px-1 text-[11px] leading-4 tabular-nums"
      style={{ top: top + 4 }}
    >
      {children}
    </div>
  );
}

const KIND_LABEL = { resistance: "Resistance", support: "Support", inside: "In channel" } as const;

/** A coin's chart dialog. `orderId`: the order it was opened from, its buy marked larger and kept in view. */
export function CoinChartDialog({
  symbol,
  orderId,
  initialInterval = "1d",
  buyLimit = false,
  onClose,
}: {
  symbol: string;
  orderId?: string;
  initialInterval?: DtChartInterval;
  /** Place limit buys from the chart: a + at the mouse's height opens one at that price. */
  buyLimit?: boolean;
  onClose: () => void;
}) {
  const [buyAt, setBuyAt] = useState<number | null>(null);
  const [interval, setTimeframe] = useState<DtChartInterval>(initialInterval);
  const [prefs, setPrefs] = useSrPrefs();
  const [volPrefs, setVolPrefs] = useVolumePrefs();
  const [rsiPrefs, setRsiPrefs] = useRsiPrefs();
  const [utPrefs, setUtPrefs] = useUtBotPrefs();
  const [settings, setSettings] = useState<"sr" | "ut" | "volume" | "rsi" | null>(null);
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
  const bars = useMemo<IndBar[]>(() => candles.map((r) => ({ o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] })), [candles]);
  const volume = useMemo(
    () => ({ prefs: volPrefs, study: volumeStudy(bars, volPrefs.opts) }),
    [bars, volPrefs],
  );
  const rsi = useMemo(() => ({ prefs: rsiPrefs, study: rsiStudy(bars, rsiPrefs.opts) }), [bars, rsiPrefs]);
  const ut = useMemo(() => ({ prefs: utPrefs, study: utBotStudy(bars, utPrefs.opts) }), [bars, utPrefs]);
  const move = useMemo(() => lastMove(candles), [candles]);

  return (
    <Dialog open onClose={onClose} full>
      <div
        data-theme="light"
        className="flex h-full min-h-0 flex-col gap-2 bg-surface p-2 text-fg sm:gap-3 sm:p-4"
      >
        {/* phone: price and ✕, timeframes, chart, indicators, each a row of its own; wider: all but the chart on one line */}
        <div className="contents sm:flex sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">{coin(symbol)}</h2>
            {move && (
              <p
                className="flex items-baseline gap-1.5 tabular-nums"
                style={{ color: move.up ? UP_TEXT : DOWN_TEXT }}
              >
                <span className="text-xl font-semibold sm:text-base">{formatPx(move.price)}</span>
                <span className="text-xs font-medium" title={`This ${TIMEFRAME_NAME[interval]} candle, from the close before it`}>
                  {move.up ? "+" : ""}
                  {move.pct.toFixed(2)}% {TIMEFRAME_NAME[interval]}
                </span>
              </p>
            )}
            <span className="flex-1 sm:hidden" />
            <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close the chart" className="sm:hidden">
              <Icon name="x" className="h-5 w-5" />
            </Button>
          </div>
          <div
            role="group"
            aria-label="Timeframe"
            className="-my-1 flex sm:my-0 sm:inline-flex sm:rounded-lg sm:border sm:border-line sm:p-0.5"
          >
            {DT_CHART_INTERVALS.map((i) => (
              <button
                key={i}
                type="button"
                aria-pressed={i === interval}
                onClick={() => setTimeframe(i)}
                className={cx(
                  "h-9 flex-1 text-[13px] font-medium transition-colors sm:h-auto sm:flex-none sm:rounded-md sm:px-2.5 sm:py-1 sm:text-xs",
                  i === interval
                    ? "font-semibold text-fg underline decoration-accent decoration-2 underline-offset-8 sm:bg-accent sm:text-accent-fg sm:no-underline"
                    : "text-fg-muted hover:text-fg sm:hover:bg-subtle",
                )}
              >
                {TIMEFRAME_NAME[i]}
              </button>
            ))}
          </div>
          {/* under the chart on a phone */}
          <div className="order-1 grid grid-cols-4 gap-1.5 sm:order-none sm:flex sm:flex-wrap sm:gap-3">
            <IndicatorToggle
              label="SR channel"
              short="SR"
              on={prefs.on}
              onToggle={() => setPrefs({ ...prefs, on: !prefs.on })}
              onSettings={() => setSettings((s) => (s === "sr" ? null : "sr"))}
            />
            <IndicatorToggle
              label="UT Bot"
              on={utPrefs.on}
              onToggle={() => setUtPrefs({ ...utPrefs, on: !utPrefs.on })}
              onSettings={() => setSettings((s) => (s === "ut" ? null : "ut"))}
            />
            <IndicatorToggle
              label="Volume"
              on={volPrefs.on}
              onToggle={() => setVolPrefs({ ...volPrefs, on: !volPrefs.on })}
              onSettings={() => setSettings((s) => (s === "volume" ? null : "volume"))}
            />
            <IndicatorToggle
              label="RSI"
              on={rsiPrefs.on}
              onToggle={() => setRsiPrefs({ ...rsiPrefs, on: !rsiPrefs.on })}
              onSettings={() => setSettings((s) => (s === "rsi" ? null : "rsi"))}
            />
          </div>
          <span className="hidden flex-1 sm:block" />
          <Button size="sm" onClick={onClose} title="Close the chart (Esc)" className="hidden sm:inline-flex">
            <Icon name="x" className="h-4 w-4" /> Close
          </Button>
        </div>
        <div className="relative -mx-2 min-h-[260px] flex-1 overflow-hidden border-y border-line sm:mx-0 sm:rounded-md sm:border-x">
          {candles.length ? (
            <CoinChart
              key={`${symbol} ${interval}`}
              candles={candles}
              title={`${coin(symbol)} · ${TIMEFRAME_NAME[interval]}`}
              days={interval === "1d" || interval === "1w"}
              orders={orderRows}
              focusId={orderId}
              channels={channels}
              colors={prefs.colors}
              volume={volume}
              rsi={rsi}
              ut={ut}
              onPick={buyLimit ? setBuyAt : undefined}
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
          {settings === "sr" && (
            <SrChannelSettings value={prefs} onSave={setPrefs} onClose={() => setSettings(null)} />
          )}
          {settings === "ut" && <UtBotSettings value={utPrefs} onSave={setUtPrefs} onClose={() => setSettings(null)} />}
          {settings === "volume" && (
            <VolumeSettings value={volPrefs} onSave={setVolPrefs} onClose={() => setSettings(null)} />
          )}
          {settings === "rsi" && <RsiSettings value={rsiPrefs} onSave={setRsiPrefs} onClose={() => setSettings(null)} />}
        </div>
        {prefs.on && candles.length > 0 && (
          <div className="order-1 -mx-2 flex shrink-0 gap-x-3 gap-y-1 overflow-x-auto whitespace-nowrap px-2 text-xs tabular-nums [scrollbar-width:none] sm:order-none sm:mx-0 sm:flex-wrap sm:overflow-visible sm:whitespace-normal sm:px-0 [&::-webkit-scrollbar]:hidden">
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
        <p className="hidden text-xs leading-relaxed text-fg-subtle sm:block">
          <span style={{ color: BUY }}>▲ B</span> your buys · <span style={{ color: SELL }}>▼ S</span> sales ·{" "}
          <span style={{ color: TP }}>▼ TP</span> sold at the take profit · dashed lines: an open position&apos;s fill
          and its TP · volume bars brighter above their average, 2× / 3× marked · candles from Binance, Vietnam time, the last candle live · drag to pan, scroll or pinch to zoom
          {buyLimit && " · + at the right edge: a limit buy at that price"}
        </p>
        {orders.error && <Alert>Could not load your orders of this coin: {errorMessage(orders.error)}</Alert>}
      </div>
      {buyAt != null && <LimitDialog symbol={symbol} price={buyAt} timeframe={interval} onClose={() => setBuyAt(null)} />}
    </Dialog>
  );
}

/** An indicator's on / off button and its settings button. */
function IndicatorToggle({
  label,
  short = label,
  on,
  onToggle,
  onSettings,
}: {
  label: string;
  /** the name on a phone */
  short?: string;
  on: boolean;
  onToggle: () => void;
  onSettings: () => void;
}) {
  return (
    <div className="flex items-stretch overflow-hidden rounded-lg border border-line text-xs sm:inline-flex">
      <button
        type="button"
        aria-pressed={on}
        onClick={onToggle}
        title={on ? `Hide ${label}` : `Show ${label}`}
        className={cx(
          "min-h-9 flex-1 whitespace-nowrap px-1 font-medium transition-colors sm:min-h-0 sm:flex-none sm:px-2.5 sm:py-1.5",
          on ? "bg-accent-soft text-accent-text" : "text-fg-muted hover:bg-subtle hover:text-fg",
        )}
      >
        <span className="sm:hidden">{short}</span>
        <span className="hidden sm:inline">{label}</span>
      </button>
      <button
        type="button"
        onClick={onSettings}
        aria-label={`${label} settings`}
        title="Settings"
        className="border-l border-line px-1.5 py-1.5 text-fg-subtle sm:px-2 hover:bg-subtle hover:text-fg"
      >
        <Icon name="settings" className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
