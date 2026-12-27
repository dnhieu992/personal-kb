import type { DtCandle } from "@pkb/contracts";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { ReactNode } from "react";
import { formatPx } from "../api";
import { isNarrow } from "./chart/chart-view";
import { alpha } from "./chart/sr-channel-primitive";

/**
 * What the candle charts share (a signal's, a coin's): TradingView's open-source Lightweight Charts with black and
 * white candles, volume in Binance's green and red, and the O H L C line on top. Always light, also when the page is dark: whoever draws
 * one puts it in a `data-theme="light"` box, so the text over it is light too. Times are Vietnam time.
 */

const TZ_OFFSET_S = 7 * 3600; // the chart has no time zones: shift epoch seconds so its UTC labels read as Vietnam time
export const UP = "#2ebd85";
export const DOWN = "#f6465d";
/** The same two for text: darker, to read on white. */
export const UP_TEXT = "#0a8f5b";
export const DOWN_TEXT = "#d9304a";

export const toTime = (ms: number) =>
  (Math.floor(ms / 1000) + TZ_OFFSET_S) as UTCTimestamp;

/** An indicator's colour as text: darkened, a yellow line's name must read on white too. */
export const ink = (color: string) => `color-mix(in srgb, ${color} 62%, black)`;

/** The charts' colours. The candles are black and white (the owner's choice): green and red are for the rest. */
export const CHART = {
  text: "#474d57",
  grid: "#f2f3f5",
  border: "#eaecef",
  entry: "#787b86",
  /** candles: outline, wick and falling body in ink; a rising body is empty */
  ink: "#000000",
  empty: "#ffffff",
} as const;

export interface Legend {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}
export const legendOf = (r: DtCandle): Legend => ({
  o: r[1],
  h: r[2],
  l: r[3],
  c: r[4],
  v: r[5],
});

const VOL = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

/**
 * An empty chart; `setCandles` (oldest first) fills it, `onHover` gives the candle under the cursor.
 * `volume: false`: no volume under the candles (the caller draws its own), the candles use the pane's full height.
 */
export function createCandleChart(el: HTMLElement, opts: { days?: boolean; volume?: boolean } = {}) {
  const withVolume = opts.volume !== false;
  const narrow = isNarrow(el.clientWidth);
  const chart = createChart(el, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: "transparent" },
      textColor: CHART.text,
      fontSize: 11,
      fontFamily:
        "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif",
      attributionLogo: true,
    },
    grid: {
      vertLines: { color: CHART.grid },
      horzLines: { color: CHART.grid },
    },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: {
      borderColor: CHART.border,
      // a phone's O H L C line wraps: keep the candles under it
      scaleMargins: { top: narrow ? 0.14 : 0.08, bottom: withVolume ? 0.22 : 0.06 },
    },
    timeScale: {
      borderColor: CHART.border,
      timeVisible: !opts.days,
      secondsVisible: false,
      barSpacing: 8,
      rightOffset: 4,
    },
  });
  const price = chart.addSeries(CandlestickSeries, {
    upColor: CHART.empty,
    downColor: CHART.ink,
    borderVisible: true,
    borderColor: CHART.ink,
    wickColor: CHART.ink,
    priceLineVisible: true,
    // its own colour: the last candle's would be white after a rise
    priceLineColor: CHART.entry,
    // on the series, not the whole chart: the volume and RSI scales keep their own format (200K, 48.96)
    priceFormat: { type: "custom", formatter: formatPx, minMove: 1e-10 },
    lastValueVisible: true,
  });
  const volume = withVolume
    ? chart.addSeries(HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "",
        lastValueVisible: false,
        priceLineVisible: false,
      })
    : null;
  volume?.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  // each candle's volume by its time, for the legend when there is no volume series
  const vols = new Map<number, number>();

  return {
    chart,
    price,
    setCandles(rows: DtCandle[]) {
      price.setData(
        rows.map((r) => ({
          time: toTime(r[0]),
          open: r[1],
          high: r[2],
          low: r[3],
          close: r[4],
        })),
      );
      vols.clear();
      for (const r of rows) vols.set(toTime(r[0]), r[5]);
      volume?.setData(
        rows.map((r) => ({
          time: toTime(r[0]),
          value: r[5],
          color: alpha(r[4] >= r[1] ? UP : DOWN, 0.5),
        })),
      );
    },
    onHover(fn: (l: Legend | null) => void) {
      chart.subscribeCrosshairMove((p: MouseEventParams<Time>) => {
        const bar = p.seriesData.get(price) as
          | { open: number; high: number; low: number; close: number }
          | undefined;
        const vol = volume
          ? (p.seriesData.get(volume) as { value: number } | undefined)
          : { value: vols.get(p.time as number) ?? 0 };
        fn(
          bar
            ? {
                o: bar.open,
                h: bar.high,
                l: bar.low,
                c: bar.close,
                v: vol?.value ?? 0,
              }
            : null,
        );
      });
    },
  };
}

/** The chart's name and one candle's O H L C and volume, over its top left corner. */
export function ChartLegend({
  title,
  legend,
  volume = true,
  children,
}: {
  /** left out where the page already says it */
  title?: string;
  legend: Legend | null;
  /** false: no Vol (a volume pane shows it) */
  volume?: boolean;
  /** a line of its own under the prices, for an indicator drawn on the candles */
  children?: ReactNode;
}) {
  const tone = { color: legend && legend.c >= legend.o ? UP_TEXT : DOWN_TEXT };
  return (
    <div className="pointer-events-none absolute left-1 top-1 z-10 flex max-w-[calc(100%-5.5rem)] flex-wrap rounded bg-surface/75 px-1 py-0.5 items-baseline gap-x-2 text-[11px] leading-4 text-fg-muted tabular-nums">
      {title && <span className="font-semibold text-fg">{title}</span>}
      {legend && (
        <>
          <span>
            O<span style={tone}> {formatPx(legend.o)}</span>
          </span>
          <span>
            H<span style={tone}> {formatPx(legend.h)}</span>
          </span>
          <span>
            L<span style={tone}> {formatPx(legend.l)}</span>
          </span>
          <span>
            C<span style={tone}> {formatPx(legend.c)}</span>
          </span>
          {volume && (
            <span>
              Vol<span style={tone}> {VOL.format(legend.v)}</span>
            </span>
          )}
        </>
      )}
      {children && <span className="flex basis-full gap-x-2">{children}</span>}
    </div>
  );
}
