import type { SrChannel, SrKind } from "@pkb/contracts";
import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

export type SrColors = Record<SrKind, string>;

/** The indicator's colours: red resistance, green support, grey when price is in the channel. */
export const SR_COLORS: SrColors = {
  resistance: "#f23645",
  support: "#089981",
  inside: "#787b86",
};

/** `#rrggbb` at an opacity, for the band's fill. */
export function alpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/**
 * The SR channels as TradingView draws them: bands across the whole chart (extend both), and a thin border. Call `set` with new channels; it redraws.
 * `look`: the fill's and the border's opacity (0: none), for other bands such as RSI's 30 to 70.
 */
export class SrChannelsPrimitive implements ISeriesPrimitive<Time> {
  constructor(private look: { fill: number; border: number } = { fill: 0.18, border: 0.55 }) {}

  private series: ISeriesApi<"Candlestick"> | null = null;
  private requestUpdate: (() => void) | null = null;
  private channels: SrChannel[] = [];
  private colors: SrColors = SR_COLORS;

  attached(p: SeriesAttachedParameter<Time>) {
    this.series = p.series as ISeriesApi<"Candlestick">;
    this.requestUpdate = p.requestUpdate;
  }
  detached() {
    this.series = null;
    this.requestUpdate = null;
  }

  set(channels: SrChannel[], colors: SrColors) {
    this.channels = channels;
    this.colors = colors;
    this.requestUpdate?.();
  }

  private y(price: number) {
    return this.series?.priceToCoordinate(price) ?? null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: Target) => {
        target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
          for (const ch of this.channels) {
            const yHi = this.y(ch.hi);
            const yLo = this.y(ch.lo);
            if (yHi === null || yLo === null) continue;
            const top = Math.min(yHi, yLo);
            const h = Math.max(1, Math.abs(yLo - yHi));
            const color = this.colors[ch.kind];
            c.fillStyle = alpha(color, this.look.fill);
            c.fillRect(0, top, mediaSize.width, h);
            if (!this.look.border) continue;
            c.strokeStyle = alpha(color, this.look.border);
            c.lineWidth = 1;
            c.strokeRect(-1, Math.round(top) + 0.5, mediaSize.width + 2, Math.round(h));
          }
        });
      },
    };
    return [{ renderer: () => renderer, zOrder: () => "bottom" }];
  }
}
