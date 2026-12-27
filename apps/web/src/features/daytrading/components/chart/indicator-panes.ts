import type { DtCandle, RsiDivergence, RsiStudy, VolumeStudy } from "@pkb/contracts";
import {
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type ISeriesPrimitive,
  type LineWidth,
  type SeriesAttachedParameter,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import { DOWN, toTime, UP } from "../candle-chart";
import type { RsiPrefs, VolumePrefs } from "./IndicatorSettings";
import { alpha, SrChannelsPrimitive } from "./sr-channel-primitive";

/**
 * The coin chart's indicator panes under the candles, TradingView style: Volume (bars against their average, the
 * 1×, 2× and 3× levels, 2× / 3× bars marked) and RSI (0 to 100, the 30–70 band, its smoothing line, Bollinger Bands
 * and divergences). `layout` adds or drops the panes; `setVolume` / `setRsi` draw them.
 */

const line = (color: string, width: LineWidth = 1, style: LineStyle = LineStyle.Solid) => ({
  color,
  lineWidth: width,
  lineStyle: style,
  priceLineVisible: false,
  lastValueVisible: false,
  crosshairMarkerVisible: false,
});
const RSI_RANGE = () => ({ priceRange: { minValue: 0, maxValue: 100 } });
const data = (candles: DtCandle[], xs: (number | null)[]) =>
  xs.flatMap((v, i) => (v == null ? [] : [{ time: toTime(candles[i][0]), value: v }]));

/** Divergence lines between two RSI pivots, with a Bull / Bear tag at the newer one. */
class DivergencePrimitive implements ISeriesPrimitive<Time> {
  private p: SeriesAttachedParameter<Time> | null = null;
  private segs: { t1: Time; v1: number; t2: Time; v2: number; kind: RsiDivergence["kind"] }[] = [];

  attached(p: SeriesAttachedParameter<Time>) {
    this.p = p;
  }
  detached() {
    this.p = null;
  }
  set(segs: DivergencePrimitive["segs"]) {
    this.segs = segs;
    this.p?.requestUpdate();
  }
  paneViews(): readonly IPrimitivePaneView[] {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) => {
        const p = this.p;
        if (!p) return;
        const ts = p.chart.timeScale();
        target.useMediaCoordinateSpace(({ context: c }) => {
          c.lineWidth = 2;
          c.font = "10px -apple-system, BlinkMacSystemFont, sans-serif";
          c.textAlign = "center";
          for (const s of this.segs) {
            const x1 = ts.timeToCoordinate(s.t1);
            const x2 = ts.timeToCoordinate(s.t2);
            const y1 = p.series.priceToCoordinate(s.v1);
            const y2 = p.series.priceToCoordinate(s.v2);
            if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
            const color = s.kind === "bull" ? UP : DOWN;
            c.strokeStyle = color;
            c.beginPath();
            c.moveTo(x1, y1);
            c.lineTo(x2, y2);
            c.stroke();
            const label = s.kind === "bull" ? "Bull" : "Bear";
            const w = c.measureText(label).width + 8;
            const y = s.kind === "bull" ? y2 + 6 : y2 - 20;
            c.fillStyle = color;
            c.fillRect(x2 - w / 2, y, w, 14);
            c.fillStyle = "#fff";
            c.fillText(label, x2, y + 10);
          }
        });
      },
    };
    return [{ renderer: () => renderer }];
  }
}

interface VolumeSeries {
  hist: ISeriesApi<"Histogram">;
  avg: ISeriesApi<"Line">;
  x2: ISeriesApi<"Line">;
  x3: ISeriesApi<"Line">;
  markers: ISeriesMarkersPluginApi<Time>;
}
interface RsiSeries {
  rsi: ISeriesApi<"Line">;
  ma: ISeriesApi<"Line">;
  upper: ISeriesApi<"Line">;
  lower: ISeriesApi<"Line">;
  band: SrChannelsPrimitive;
  div: DivergencePrimitive;
}

export class IndicatorPanes {
  private vol: VolumeSeries | null = null;
  private rsi: RsiSeries | null = null;

  /** `narrow`: a phone, where the candles get more of the height and the volume marks no text */
  constructor(
    private chart: IChartApi,
    private narrow = false,
  ) {}

  /** Adds or drops the panes: Volume right under the candles, then RSI. */
  layout(volume: boolean, rsi: boolean) {
    if (!!this.vol === volume && !!this.rsi === rsi) return;
    this.drop();
    let pane = 1;
    if (volume) {
      const at = pane++;
      const hist = this.chart.addSeries(
        HistogramSeries,
        { priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: true },
        at,
      );
      const avg = this.chart.addSeries(LineSeries, line("#f9cf3a", 2), at);
      const x2 = this.chart.addSeries(LineSeries, line("#f9cf3a", 1, LineStyle.Dashed), at);
      const x3 = this.chart.addSeries(LineSeries, line("#f9cf3a", 1, LineStyle.Dashed), at);
      // room at the top for the legend and the 2× / 3× marks
      hist.priceScale().applyOptions({ scaleMargins: { top: 0.3, bottom: 0 } });
      this.vol = { hist, avg, x2, x3, markers: createSeriesMarkers(hist, []) };
    }
    if (rsi) {
      const at = pane++;
      const opts = { ...line("#7e57c2"), autoscaleInfoProvider: RSI_RANGE, priceFormat: { type: "price" as const, precision: 2, minMove: 0.01 } };
      const r = this.chart.addSeries(LineSeries, { ...opts, lastValueVisible: true, crosshairMarkerVisible: true }, at);
      const ma = this.chart.addSeries(LineSeries, opts, at);
      const upper = this.chart.addSeries(LineSeries, opts, at);
      const lower = this.chart.addSeries(LineSeries, opts, at);
      r.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } });
      const band = new SrChannelsPrimitive({ fill: 0.08, border: 0 });
      r.attachPrimitive(band);
      const div = new DivergencePrimitive();
      r.attachPrimitive(div);
      for (const [price, style] of [
        [70, LineStyle.Dashed],
        [50, LineStyle.Dotted],
        [30, LineStyle.Dashed],
      ] as const)
        r.createPriceLine({ price, color: "#787b86", lineWidth: 1, lineStyle: style, axisLabelVisible: false, title: "" });
      this.rsi = { rsi: r, ma, upper, lower, band, div };
    }
    // the candles keep most of the height
    const panes = this.chart.panes();
    panes[0]?.setStretchFactor(this.narrow ? 5 : 3);
    for (const p of panes.slice(1)) p.setStretchFactor(1);
  }

  drop() {
    const v = this.vol;
    const r = this.rsi;
    this.vol = null;
    this.rsi = null;
    for (const s of [v?.hist, v?.avg, v?.x2, v?.x3, r?.rsi, r?.ma, r?.upper, r?.lower]) if (s) this.chart.removeSeries(s);
  }

  setVolume(candles: DtCandle[], s: VolumeStudy, prefs: VolumePrefs) {
    const v = this.vol;
    if (!v) return;
    const strength = [0.35, 0.6, 0.85, 1];
    v.hist.setData(
      candles.map((c, i) => ({
        time: toTime(c[0]),
        value: c[5],
        color: alpha(s.up[i] ? UP : DOWN, strength[s.level[i]]),
      })),
    );
    const width = prefs.levelWidth as LineWidth;
    const thin = Math.max(1, prefs.levelWidth - 1) as LineWidth;
    v.avg.applyOptions({ color: prefs.levelColor, lineWidth: width });
    v.x2.applyOptions({ color: prefs.levelColor, lineWidth: thin });
    v.x3.applyOptions({ color: prefs.levelColor, lineWidth: thin });
    const show = prefs.opts.showLevels;
    v.avg.setData(show ? data(candles, s.avg) : []);
    v.x2.setData(show ? data(candles, s.avg.map((a) => (a == null ? null : a * 2))) : []);
    v.x3.setData(show ? data(candles, s.avg.map((a) => (a == null ? null : a * 3))) : []);
    v.markers.setMarkers(
      candles.flatMap((c, i): SeriesMarker<Time>[] => {
        const lv = s.level[i];
        if (!((lv === 2 && prefs.opts.mark2x) || (lv === 3 && prefs.opts.mark3x))) return [];
        return [
          {
            time: toTime(c[0]),
            position: "aboveBar",
            shape: "circle",
            size: lv === 3 ? 1 : 0.6,
            color: s.up[i] ? UP : DOWN,
            text: this.narrow ? undefined : `${lv}×`,
          },
        ];
      }),
    );
  }

  setRsi(candles: DtCandle[], s: RsiStudy, prefs: RsiPrefs) {
    const r = this.rsi;
    if (!r) return;
    r.rsi.applyOptions({ color: prefs.colors.rsi });
    r.ma.applyOptions({ color: prefs.colors.ma });
    r.upper.applyOptions({ color: prefs.colors.bands });
    r.lower.applyOptions({ color: prefs.colors.bands });
    r.rsi.setData(data(candles, s.rsi));
    r.ma.setData(data(candles, s.ma));
    r.upper.setData(data(candles, s.upper));
    r.lower.setData(data(candles, s.lower));
    r.band.set([{ hi: 70, lo: 30, strength: 0, kind: "inside" }], {
      inside: prefs.colors.rsi,
      resistance: prefs.colors.rsi,
      support: prefs.colors.rsi,
    });
    r.div.set(
      s.divergences.map((d) => ({
        t1: toTime(candles[d.from][0]),
        v1: s.rsi[d.from]!,
        t2: toTime(candles[d.idx][0]),
        v2: s.rsi[d.idx]!,
        kind: d.kind,
      })),
    );
  }

  /** Top of each indicator pane, in px from the chart's top (for their legends). */
  tops(): { volume?: number; rsi?: number } {
    const panes = this.chart.panes();
    const out: { volume?: number; rsi?: number } = {};
    let y = 0;
    for (const p of panes) {
      const series = p.getSeries();
      if (this.vol && series.includes(this.vol.hist)) out.volume = y;
      if (this.rsi && series.includes(this.rsi.rsi)) out.rsi = y;
      y += p.getHeight() + 1; // the separator
    }
    return out;
  }
}
