import type { DtCandle } from "@pkb/contracts";
import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { formatPx } from "../../api";
import { extremes, type Extreme } from "./chart-view";

/** The highest and lowest price in view, written at their candles with a short line, as Binance's app does. */
export class ExtremesPrimitive implements ISeriesPrimitive<Time> {
  constructor(private color: string) {}

  private p: SeriesAttachedParameter<Time> | null = null;
  private candles: DtCandle[] = [];

  attached(p: SeriesAttachedParameter<Time>) {
    this.p = p;
  }
  detached() {
    this.p = null;
  }
  set(candles: DtCandle[]) {
    this.candles = candles;
    this.p?.requestUpdate();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) => {
        const p = this.p;
        const ts = p?.chart.timeScale();
        const range = ts?.getVisibleLogicalRange();
        const found = range && extremes(this.candles, range.from, range.to);
        if (!p || !ts || !found) return;
        target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
          c.font = "11px -apple-system, BlinkMacSystemFont, Roboto, sans-serif";
          c.textBaseline = "middle";
          c.strokeStyle = c.fillStyle = this.color;
          c.lineWidth = 1;
          const write = (e: Extreme) => {
            const x = ts.logicalToCoordinate(e.idx as Logical);
            const y = p.series.priceToCoordinate(e.price);
            if (x == null || y == null) return;
            // towards the middle, where there is room
            const dir = x < mediaSize.width / 2 ? 1 : -1;
            const line = Math.round(y) + 0.5;
            c.beginPath();
            c.moveTo(x, line);
            c.lineTo(x + dir * 18, line);
            c.stroke();
            c.textAlign = dir > 0 ? "left" : "right";
            c.fillText(formatPx(e.price), x + dir * 21, line);
          };
          write(found.high);
          write(found.low);
        });
      },
    };
    return [{ renderer: () => renderer, zOrder: () => "top" }];
  }
}
