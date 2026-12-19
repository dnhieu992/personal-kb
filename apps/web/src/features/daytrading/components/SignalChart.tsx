import type { DtCandle } from "@pkb/contracts";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  type AutoscaleInfo,
  type IChartApi,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitive,
  type ISeriesPrimitiveAxisView,
  type Logical,
  type MouseEventParams,
  type SeriesAttachedParameter,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { formatPx } from "../api";

/**
 * A 30m candle chart in TradingView's own style (their open-source Lightweight Charts), with the setup drawn like its
 * "long position" tool: a teal box from the entry up to the take profit, a red box down to the stop loss, from when
 * the signal was made to when it ended; scroll to pan, wheel to zoom. Times are Vietnam time.
 */

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const HALF_HOUR = 1_800_000;
const TZ_OFFSET_S = 7 * 3600; // the chart has no time zones: shift epoch seconds so its UTC labels read as Vietnam time
const UP = "#089981";
const DOWN = "#f23645";

export interface ChartSetup {
  entry: number;
  tp: number;
  sl: number;
  /** epoch ms the box starts (signal made) and ends (expiry or close) */
  from: number;
  to: number;
  /** optional exit marker */
  exit?: { at: number; price: number } | null;
}

const toTime = (ms: number) =>
  (Math.floor(ms / 1000) + TZ_OFFSET_S) as UTCTimestamp;
const pct = (a: number, b: number) => `${(((b - a) / a) * 100).toFixed(2)}%`;

interface Theme {
  text: string;
  grid: string;
  border: string;
  entry: string;
}
const LIGHT: Theme = {
  text: "#131722",
  grid: "#f0f3fa",
  border: "#e0e3eb",
  entry: "#787b86",
};
const DARK: Theme = {
  text: "#d1d4dc",
  grid: "#2a2e39",
  border: "#2a2e39",
  entry: "#868993",
};

/** TradingView's long position tool as a series primitive: the two boxes, the entry line, texts and axis labels. */
class LongPosition implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<"Candlestick"> | null = null;

  constructor(
    private readonly s: ChartSetup,
    private readonly bars: number[],
    private readonly theme: Theme,
  ) {}

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi;
    this.series = p.series as ISeriesApi<"Candlestick">;
  }
  detached() {
    this.chart = this.series = null;
  }

  /** x of a time, also before the first and after the last candle (TradingView draws into the future too). */
  private x(ms: number): number | null {
    if (!this.chart || !this.bars.length) return null;
    const first = this.bars[0];
    const logical = (ms - first) / HALF_HOUR;
    return this.chart.timeScale().logicalToCoordinate(logical as Logical);
  }
  private y(price: number) {
    return this.series?.priceToCoordinate(price) ?? null;
  }

  autoscaleInfo(): AutoscaleInfo {
    return { priceRange: { minValue: this.s.sl, maxValue: this.s.tp } };
  }

  paneViews(): readonly IPrimitivePaneView[] {
    const self = this;
    const renderer: IPrimitivePaneRenderer = {
      draw(target: Target) {
        const x1 = self.x(self.s.from);
        const x2 = self.x(self.s.to);
        const [yTp, yEn, ySl] = [
          self.y(self.s.tp),
          self.y(self.s.entry),
          self.y(self.s.sl),
        ];
        if (
          x1 === null ||
          x2 === null ||
          yTp === null ||
          yEn === null ||
          ySl === null
        )
          return;
        target.useMediaCoordinateSpace(({ context: c }) => {
          const left = Math.min(x1, x2);
          const w = Math.max(2, Math.abs(x2 - x1));
          c.fillStyle = "rgba(8, 153, 129, 0.2)";
          c.fillRect(left, yTp, w, yEn - yTp);
          c.fillStyle = "rgba(242, 54, 69, 0.2)";
          c.fillRect(left, yEn, w, ySl - yEn);
          c.strokeStyle = self.theme.entry;
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(left, Math.round(yEn) + 0.5);
          c.lineTo(left + w, Math.round(yEn) + 0.5);
          c.stroke();
          if (w < 90) return;
          c.font =
            "11px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif";
          c.textAlign = "center";
          c.textBaseline = "middle";
          const tag = (text: string, y: number, bg: string) => {
            const tw = c.measureText(text).width + 12;
            const cx = left + w / 2;
            c.fillStyle = bg;
            c.beginPath();
            c.roundRect(cx - tw / 2, y - 9, tw, 18, 3);
            c.fill();
            c.fillStyle = "#ffffff";
            c.fillText(text, cx, y + 0.5);
          };
          const { entry, tp, sl } = self.s;
          tag(`Target: ${formatPx(tp)} (${pct(entry, tp)})`, yTp + 12, UP);
          tag(
            `Stop: ${formatPx(sl)} (${pct(entry, sl).replace("-", "")})`,
            ySl - 12,
            DOWN,
          );
          tag(
            `Entry ${formatPx(entry)} · R:R ${((tp - entry) / (entry - sl)).toFixed(2)}`,
            yEn,
            self.theme.entry,
          );
        });
      },
    };
    return [{ renderer: () => renderer, zOrder: () => "bottom" }];
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const label = (price: number, back: string): ISeriesPrimitiveAxisView => ({
      coordinate: () => this.y(price) ?? -100,
      text: () => formatPx(price),
      textColor: () => "#ffffff",
      backColor: () => back,
    });
    return [
      label(this.s.tp, UP),
      label(this.s.entry, this.theme.entry),
      label(this.s.sl, DOWN),
    ];
  }
}

interface Legend {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

const VOL = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

export function SignalChart({
  candles,
  setup,
  symbol,
}: {
  candles: DtCandle[];
  setup: ChartSetup;
  symbol?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [legend, setLegend] = useState<Legend | null>(null);
  // Callers build `setup` inline: redraw only when its values change, not on every render.
  const key = JSON.stringify(setup);
  const setupRef = useRef(setup);
  setupRef.current = setup;

  useEffect(() => {
    const el = box.current;
    if (!el || !candles.length) return;
    const setup = setupRef.current;
    const dark = document.documentElement.dataset.theme === "dark";
    const theme = dark ? DARK : LIGHT;
    const rows = [...candles].sort((a, b) => a[0] - b[0]);
    const last = rows[rows.length - 1];
    const legendOf = (r: DtCandle): Legend => ({
      o: r[1],
      h: r[2],
      l: r[3],
      c: r[4],
      v: r[5],
    });
    setLegend(legendOf(last));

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
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: theme.border,
        timeVisible: true,
        secondsVisible: false,
        barSpacing: 8,
        rightOffset: 4,
      },
      localization: { priceFormatter: (p: number) => formatPx(p) },
    });

    const price = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderVisible: false,
      wickUpColor: UP,
      wickDownColor: DOWN,
      priceLineVisible: true,
      lastValueVisible: true,
    });
    price.setData(
      rows.map((r) => ({
        time: toTime(r[0]),
        open: r[1],
        high: r[2],
        low: r[3],
        close: r[4],
      })),
    );

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume
      .priceScale()
      .applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volume.setData(
      rows.map((r) => ({
        time: toTime(r[0]),
        value: r[5],
        color:
          r[4] >= r[1] ? "rgba(8, 153, 129, 0.5)" : "rgba(242, 54, 69, 0.5)",
      })),
    );

    price.attachPrimitive(
      new LongPosition(
        setup,
        rows.map((r) => r[0]),
        theme,
      ),
    );
    if (setup.exit) {
      const at = Math.floor(setup.exit.at / HALF_HOUR) * HALF_HOUR;
      if (rows.some((r) => r[0] === at))
        createSeriesMarkers(price, [
          {
            time: toTime(at),
            position: "aboveBar",
            shape: "arrowDown",
            color: theme.entry,
            text: `Exit ${formatPx(setup.exit.price)}`,
          },
        ]);
    }

    // Open on the setup: its box and what came before, with room for the part still in the future.
    const lastIdx = rows.length - 1;
    const endIdx = Math.max(lastIdx, (setup.to - rows[0][0]) / HALF_HOUR) + 4;
    const visible = Math.max(30, Math.floor(el.clientWidth / 8));
    chart
      .timeScale()
      .setVisibleLogicalRange({ from: endIdx - visible, to: endIdx });

    const onMove = (p: MouseEventParams<Time>) => {
      const bar = p.seriesData.get(price) as
        { open: number; high: number; low: number; close: number } | undefined;
      const vol = p.seriesData.get(volume) as { value: number } | undefined;
      setLegend(
        bar
          ? {
              o: bar.open,
              h: bar.high,
              l: bar.low,
              c: bar.close,
              v: vol?.value ?? 0,
            }
          : legendOf(last),
      );
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
    };
  }, [candles, key]);

  if (!candles.length)
    return (
      <p className="py-10 text-center text-sm text-fg-muted">
        No chart for this signal (signals made before charts were kept have
        none).
      </p>
    );
  const tone =
    legend && legend.c >= legend.o ? "text-[#089981]" : "text-[#f23645]";
  return (
    <div className="relative h-[420px] w-full overflow-hidden rounded-md border border-line sm:h-[480px]">
      <div ref={box} className="absolute inset-0" />
      <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex flex-wrap items-baseline gap-x-2 text-[11px] tabular-nums">
        <span className="font-semibold">
          {symbol ? `${symbol} · 30 · Binance` : "30m · Binance"}
        </span>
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
            <span>
              Vol<span className={tone}> {VOL.format(legend.v)}</span>
            </span>
          </>
        )}
      </div>
    </div>
  );
}
