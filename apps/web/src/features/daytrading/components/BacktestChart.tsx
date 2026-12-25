import type { DtBacktestReport } from "@pkb/contracts";
import {
  ColorType,
  createChart,
  CrosshairMode,
  LineSeries,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/shared/ui/primitives";
import { pnl, tone } from "./order-format";

/** Two hues that stay apart for colour-blind readers, one step for each theme. */
const COLORS = {
  light: { claude: "#257de0", hold: "#f47230", text: "#666a76", grid: "#eceef2" },
  dark: { claude: "#338ced", hold: "#e76624", text: "#9699a5", grid: "#28292f" },
};

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function Key({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-0.5 w-4 rounded-full" style={{ background: color }} />
      <span className="text-fg-muted">{label}</span>
      <span className={cx("font-medium tabular-nums", tone(value))}>
        {pnl(value)}
      </span>
    </span>
  );
}

/** Profit in USDT day by day, Claude against buying and holding; the line on top gives both on the day under the cursor. */
export function BacktestChart({ curve }: { curve: DtBacktestReport["curve"] }) {
  const el = useRef<HTMLDivElement>(null);
  const [dark, setDark] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const colors = dark ? COLORS.dark : COLORS.light;

  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.dataset.theme === "dark");
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!el.current) return;
    const chart = createChart(el.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: colors.text,
        fontSize: 11,
        attributionLogo: true,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: colors.grid },
      },
      crosshair: { mode: CrosshairMode.Magnet },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderColor: colors.grid, fixLeftEdge: true, fixRightEdge: true },
      handleScroll: false,
      handleScale: false,
      localization: {
        locale: "en-GB",
        priceFormatter: (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`,
      },
    });
    const time = (t: string) => (Date.parse(t) / 1000) as UTCTimestamp;
    const line = (color: string, k: "claude" | "hold") => {
      const s = chart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      s.setData(curve.map((p) => ({ time: time(p.t), value: p[k] })));
      return s;
    };
    line(colors.hold, "hold");
    line(colors.claude, "claude").createPriceLine({
      price: 0,
      color: colors.text,
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: false,
      title: "",
    });
    chart.timeScale().fitContent();
    const index = new Map(curve.map((p, i) => [time(p.t) as number, i]));
    chart.subscribeCrosshairMove((e) =>
      setAt(e.time == null ? null : (index.get(e.time as number) ?? null)),
    );
    return () => chart.remove();
  }, [curve, colors]);

  const p = curve[at ?? curve.length - 1];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <Key color={colors.claude} label="Claude" value={p.claude} />
        <Key color={colors.hold} label="Buy and hold" value={p.hold} />
        <span className="text-fg-subtle">{DAY.format(new Date(p.t))}</span>
      </div>
      <div
        ref={el}
        className="mt-2 h-64 w-full sm:h-72"
        role="img"
        aria-label={`Profit over time: Claude ends at ${pnl(curve[curve.length - 1].claude)}, buying and holding at ${pnl(curve[curve.length - 1].hold)}. The table of periods has the numbers.`}
      />
    </div>
  );
}
