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

/**
 * What the candle charts share (a signal's, a coin's): TradingView's own look (their open-source Lightweight Charts)
 * with candles, volume and the O H L C line on top. Times are Vietnam time.
 */

const TZ_OFFSET_S = 7 * 3600; // the chart has no time zones: shift epoch seconds so its UTC labels read as Vietnam time
export const UP = "#089981";
export const DOWN = "#f23645";

export const toTime = (ms: number) =>
  (Math.floor(ms / 1000) + TZ_OFFSET_S) as UTCTimestamp;

export interface Theme {
  text: string;
  grid: string;
  border: string;
  entry: string;
  /** black and white candles: outline, wick and falling body in ink; a rising body is empty (the page behind it) */
  ink: string;
  empty: string;
}
const LIGHT: Theme = {
  text: "#131722",
  grid: "#f0f3fa",
  border: "#e0e3eb",
  entry: "#787b86",
  ink: "#000000",
  empty: "#ffffff",
};
const DARK: Theme = {
  text: "#d1d4dc",
  grid: "#2a2e39",
  border: "#2a2e39",
  entry: "#868993",
  ink: "#d1d4dc",
  empty: "#17171b",
};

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
 * An empty chart in the page's theme; `setCandles` (oldest first) fills it, `onHover` gives the candle under the cursor.
 * `volume: false`: no volume under the candles (the caller draws its own), the candles use the pane's full height.
 */
export function createCandleChart(el: HTMLElement, opts: { days?: boolean; volume?: boolean } = {}) {
  const withVolume = opts.volume !== false;
  const dark = document.documentElement.dataset.theme === "dark";
  const theme = dark ? DARK : LIGHT;
  const chart = createChart(el, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: "transparent" },
      textColor: theme.text,
      fontSize: 11,
      fontFamily:
        "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif",
      attributionLogo: true,
    },
    grid: {
      vertLines: { color: theme.grid },
      horzLines: { color: theme.grid },
    },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: {
      borderColor: theme.border,
      scaleMargins: { top: 0.08, bottom: withVolume ? 0.22 : 0.06 },
    },
    timeScale: {
      borderColor: theme.border,
      timeVisible: !opts.days,
      secondsVisible: false,
      barSpacing: 8,
      rightOffset: 4,
    },
    localization: { priceFormatter: (p: number) => formatPx(p) },
  });
  const price = chart.addSeries(CandlestickSeries, {
    upColor: theme.empty,
    downColor: theme.ink,
    borderVisible: true,
    borderColor: theme.ink,
    wickColor: theme.ink,
    priceLineVisible: true,
    // its own colour: the last candle's would be white after a rise
    priceLineColor: theme.entry,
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
    theme,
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
          color:
            r[4] >= r[1] ? "rgba(8, 153, 129, 0.5)" : "rgba(242, 54, 69, 0.5)",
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
  title: string;
  legend: Legend | null;
  /** false: no Vol (a volume pane shows it) */
  volume?: boolean;
  /** a line of its own under the prices, for an indicator drawn on the candles */
  children?: ReactNode;
}) {
  const tone =
    legend && legend.c >= legend.o ? "text-[#089981]" : "text-[#f23645]";
  return (
    <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex max-w-[calc(100%-5.5rem)] flex-wrap items-baseline gap-x-2 text-[11px] leading-4 tabular-nums">
      <span className="font-semibold">{title}</span>
      {legend && (
        <>
          <span>
            O<span className={tone}> {formatPx(legend.o)}</span>
          </span>
          <span>
            H<span className={tone}> {formatPx(legend.h)}</span>
          </span>
          <span>
            L<span className={tone}> {formatPx(legend.l)}</span>
          </span>
          <span>
            C<span className={tone}> {formatPx(legend.c)}</span>
          </span>
          {volume && (
            <span>
              Vol<span className={tone}> {VOL.format(legend.v)}</span>
            </span>
          )}
        </>
      )}
      {children && <span className="flex basis-full gap-x-2">{children}</span>}
    </div>
  );
}
