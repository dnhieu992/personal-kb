import type { DtCandle } from "@pkb/contracts";
import {
  createSeriesMarkers,
  type AutoscaleInfo,
  type IChartApi,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitive,
  type ISeriesPrimitiveAxisView,
  type Logical,
  type SeriesAttachedParameter,
  type Time,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { formatPx } from "../api";
import {
  CHART,
  ChartLegend,
  createCandleChart,
  DOWN,
  legendOf,
  toTime,
  UP,
  type Legend,
} from "./candle-chart";
import { alpha } from "./chart/sr-channel-primitive";

/**
 * A 30m candle chart (see candle-chart) with the setup drawn like TradingView's "long position" tool: a teal box
 * from the entry up to the take profit, a red box down to the stop loss, from when the signal was made to when it ended; scroll to pan, wheel to zoom. Times are Vietnam time.
 */

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const HALF_HOUR = 1_800_000;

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

const pct = (a: number, b: number) => `${(((b - a) / a) * 100).toFixed(2)}%`;

/** TradingView's long position tool as a series primitive: the two boxes, the entry line, texts and axis labels. */
class LongPosition implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<"Candlestick"> | null = null;

  constructor(
    private readonly s: ChartSetup,
    private readonly bars: number[],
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
          c.fillStyle = alpha(UP, 0.2);
          c.fillRect(left, yTp, w, yEn - yTp);
          c.fillStyle = alpha(DOWN, 0.2);
          c.fillRect(left, yEn, w, ySl - yEn);
          c.strokeStyle = CHART.entry;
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
            CHART.entry,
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
      label(this.s.entry, CHART.entry),
      label(this.s.sl, DOWN),
    ];
  }
}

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
    const rows = [...candles].sort((a, b) => a[0] - b[0]);
    const last = legendOf(rows[rows.length - 1]);
    setLegend(last);

    const { chart, price, setCandles, onHover } = createCandleChart(el);
    setCandles(rows);
    price.attachPrimitive(
      new LongPosition(
        setup,
        rows.map((r) => r[0]),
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
            color: CHART.entry,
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

    onHover((l) => setLegend(l ?? last));
    return () => chart.remove();
  }, [candles, key]);

  if (!candles.length)
    return (
      <p className="py-10 text-center text-sm text-fg-muted">
        No chart for this signal (signals made before charts were kept have
        none).
      </p>
    );
  return (
    <div
      data-theme="light"
      className="relative h-[420px] w-full overflow-hidden rounded-md border border-line bg-surface text-fg sm:h-[480px]"
    >
      <div ref={box} className="absolute inset-0" />
      <ChartLegend
        title={symbol ? `${symbol} · 30 · Binance` : "30m · Binance"}
        legend={legend}
      />
    </div>
  );
}
