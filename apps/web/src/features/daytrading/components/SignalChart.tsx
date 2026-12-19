import type { DtCandle } from "@pkb/contracts";
import { useEffect, useRef, useState } from "react";
import { formatPx } from "../api";

/**
 * A 30m candle chart drawn as SVG, with the long setup like TradingView's "long position" tool: green box from the
 * entry up to the take profit, red box down to the stop loss, from when the signal was made to when it ended.
 */

const PRICE_H = 300;
const VOL_TOP = 316;
const VOL_H = 64;
const AXIS_Y = VOL_TOP + VOL_H + 16;
const H = AXIS_Y + 6;
const PAD_L = 8;
const PAD_R = 76;
const HALF_HOUR = 1_800_000;

const TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const label = (t: number) => TIME.format(new Date(t));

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

export function SignalChart({
  candles,
  setup,
}: {
  candles: DtCandle[];
  setup: ChartSetup;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at the real pixel width (not scaled), so labels stay readable on a phone.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(820);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setW(Math.max(300, Math.round(e.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [candles.length > 0]);
  if (!candles.length)
    return (
      <p className="py-10 text-center text-sm text-fg-muted">
        No chart stored for this setup.
      </p>
    );

  const n = candles.length;
  const slot = (W - PAD_L - PAD_R) / n;
  const x = (i: number) => PAD_L + slot * (i + 0.5);
  const t0 = candles[0][0];
  /** x of a time, also outside the candles (the box may run past the last one) */
  const xt = (t: number) =>
    Math.min(W - PAD_R, Math.max(PAD_L, x((t - t0) / HALF_HOUR)));

  let lo = Math.min(setup.sl, ...candles.map((c) => c[3]));
  let hi = Math.max(setup.tp, ...candles.map((c) => c[2]));
  const pad = (hi - lo) * 0.06 || hi * 0.01;
  lo -= pad;
  hi += pad;
  const y = (p: number) => 8 + ((hi - p) / (hi - lo)) * (PRICE_H - 16);
  const vMax = Math.max(...candles.map((c) => c[5])) || 1;
  const bodyW = Math.max(1, slot * 0.65);

  const bx0 = xt(setup.from);
  const bx1 = Math.max(bx0 + 4, xt(setup.to));
  const ticks = Math.max(
    1,
    Math.round(n / Math.max(2, Math.floor((W - PAD_R) / 110))),
  );
  const h = hover == null ? null : candles[hover];

  const LEVEL = {
    tp: ["stroke-success-text", "fill-success-text"],
    entry: ["stroke-fg-muted", "fill-fg-muted"],
    sl: ["stroke-danger-text", "fill-danger-text"],
  } as const;
  const level = (p: number, kind: keyof typeof LEVEL, text: string) => (
    <g>
      <line
        x1={PAD_L}
        x2={W - PAD_R}
        y1={y(p)}
        y2={y(p)}
        className={LEVEL[kind][0]}
        strokeDasharray="4 4"
        strokeWidth={1}
      />
      <rect
        x={W - PAD_R + 2}
        y={y(p) - 9}
        width={PAD_R - 4}
        height={18}
        rx={3}
        className={LEVEL[kind][1]}
      />
      <text
        x={W - PAD_R + 6}
        y={y(p) + 4}
        className="fill-white text-[10px] font-medium tabular-nums"
      >
        {text} {formatPx(p)}
      </text>
    </g>
  );

  return (
    <div ref={box} className="space-y-1">
      <div className="min-h-5 text-xs tabular-nums text-fg-muted">
        {h ? (
          <>
            {label(h[0])} · O {formatPx(h[1])} H {formatPx(h[2])} L{" "}
            {formatPx(h[3])} C{" "}
            <span
              className={
                h[4] >= h[1] ? "text-success-text" : "text-danger-text"
              }
            >
              {formatPx(h[4])}
            </span>{" "}
            · Vol {formatPx(h[5])}
          </>
        ) : (
          <>30m · {n} candles · Vietnam time</>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block max-w-full select-none"
        role="img"
        aria-label="30 minute chart with the long setup"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.floor((px - PAD_L) / slot);
          setHover(i >= 0 && i < n ? i : null);
        }}
      >
        {/* long position: reward above the entry, risk below */}
        <rect
          x={bx0}
          y={y(setup.tp)}
          width={bx1 - bx0}
          height={y(setup.entry) - y(setup.tp)}
          className="fill-success-text/15"
        />
        <rect
          x={bx0}
          y={y(setup.entry)}
          width={bx1 - bx0}
          height={y(setup.sl) - y(setup.entry)}
          className="fill-danger-text/15"
        />
        {level(setup.tp, "tp", "TP")}
        {level(setup.entry, "entry", "Buy")}
        {level(setup.sl, "sl", "SL")}

        {candles.map((c, i) => {
          const up = c[4] >= c[1];
          const stroke = up ? "stroke-success-text" : "stroke-danger-text";
          const fill = up ? "fill-success-text" : "fill-danger-text";
          const top = y(Math.max(c[1], c[4]));
          const vh = (c[5] / vMax) * VOL_H;
          return (
            <g key={c[0]} opacity={hover == null || hover === i ? 1 : 0.85}>
              <line
                x1={x(i)}
                x2={x(i)}
                y1={y(c[2])}
                y2={y(c[3])}
                className={stroke}
                strokeWidth={1}
              />
              <rect
                x={x(i) - bodyW / 2}
                y={top}
                width={bodyW}
                height={Math.max(1, y(Math.min(c[1], c[4])) - top)}
                className={fill}
              />
              <rect
                x={x(i) - bodyW / 2}
                y={VOL_TOP + VOL_H - vh}
                width={bodyW}
                height={vh}
                className={fill}
                opacity={0.35}
              />
            </g>
          );
        })}

        {setup.exit && (
          <circle
            cx={xt(setup.exit.at)}
            cy={y(setup.exit.price)}
            r={4}
            className="fill-accent stroke-white"
            strokeWidth={1.5}
          />
        )}
        {hover != null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={0}
            y2={VOL_TOP + VOL_H}
            className="stroke-fg-subtle"
            strokeWidth={0.5}
          />
        )}

        <line
          x1={PAD_L}
          x2={W - PAD_R}
          y1={VOL_TOP + VOL_H}
          y2={VOL_TOP + VOL_H}
          className="stroke-line"
        />
        {candles.map((c, i) =>
          i % ticks === 0 && x(i) > 36 && x(i) < W - PAD_R - 36 ? (
            <text
              key={c[0]}
              x={x(i)}
              y={AXIS_Y}
              textAnchor="middle"
              className="fill-fg-subtle text-[10px] tabular-nums"
            >
              {label(c[0])}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}
