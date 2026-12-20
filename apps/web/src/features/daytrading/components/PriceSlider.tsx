import { cx } from "@/shared/ui/primitives";

/** A price to 6 significant digits: what a % pick writes into the price box. */
export const sig = (v: number) => Number(v.toPrecision(6));

/** px: the slider thumb; tick labels sit under its centre at each step */
const THUMB = 16;

const TONES = {
  success: {
    color: "var(--success)",
    thumb:
      "[&::-webkit-slider-thumb]:bg-success [&::-moz-range-thumb]:bg-success",
  },
  danger: {
    color: "var(--danger)",
    thumb:
      "[&::-webkit-slider-thumb]:bg-danger [&::-moz-range-thumb]:bg-danger",
  },
  accent: {
    color: "var(--accent)",
    thumb:
      "[&::-webkit-slider-thumb]:bg-accent [&::-moz-range-thumb]:bg-accent",
  },
} as const;

/** The step of `marks` closest to `value` (the first one when there is none). */
export function nearest(marks: number[], value: number | null): number {
  if (value == null) return 0;
  return marks.reduce(
    (best, m, i) =>
      Math.abs(m - value) < Math.abs(marks[best] - value) ? i : best,
    0,
  );
}

/**
 * A slider over fixed % steps with their labels under it (clickable too). `value` is the % the price box holds now:
 * the thumb sits on the closest step, bold when `active`. The track fills from the start up to the thumb, or from
 * the thumb to the end with `fill="end"` (when the price now is at the end, as for a buy below it).
 */
export function PriceSlider({
  marks,
  value,
  active,
  onPick,
  disabled,
  label,
  tone,
  fill = "start",
}: {
  marks: number[];
  value: number | null;
  active: boolean;
  onPick: (mark: number) => void;
  disabled?: boolean;
  label: string;
  tone: keyof typeof TONES;
  fill?: "start" | "end";
}) {
  const idx = nearest(marks, value);
  const at = (i: number) => (i / (marks.length - 1)) * 100;
  const t = TONES[tone];
  const [a, b] = fill === "start" ? [0, at(idx)] : [at(idx), 100];
  const off = "rgb(var(--line-strong))";
  const on = `rgb(${t.color})`;
  return (
    <div className="px-0.5">
      <input
        type="range"
        min={0}
        max={marks.length - 1}
        step={1}
        value={idx}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={`${marks[idx]}%`}
        onChange={(e) => onPick(marks[Number(e.target.value)])}
        className={cx(
          "h-1.5 w-full cursor-pointer appearance-none rounded-full bg-transparent outline-none disabled:cursor-default disabled:opacity-50",
          "focus-visible:ring-[3px] focus-visible:ring-accent/25",
          "[&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-surface [&::-webkit-slider-thumb]:shadow-md",
          "[&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-surface [&::-moz-range-thumb]:shadow-md",
          t.thumb,
        )}
        style={{
          background: `linear-gradient(to right, ${off} ${a}%, ${on} ${a}%, ${on} ${b}%, ${off} ${b}%)`,
        }}
      />
      <div className="relative mt-1.5 h-4">
        {marks.map((m, i) => {
          const f = at(i);
          return (
            <button
              key={m}
              type="button"
              tabIndex={-1}
              disabled={disabled}
              onClick={() => onPick(m)}
              style={{
                left: `calc(${f}% + ${THUMB / 2 - (THUMB * f) / 100}px)`,
              }}
              className={cx(
                "absolute -translate-x-1/2 text-2xs tabular-nums transition-colors hover:text-fg",
                i === idx && active
                  ? "font-semibold text-fg"
                  : "text-fg-subtle",
              )}
            >
              {m}%
            </button>
          );
        })}
      </div>
    </div>
  );
}
