import { type DtOrdersSummary, unrealisedPnl } from "@pkb/contracts";
import { type ReactNode, useState } from "react";
import { Input, cx } from "@/shared/ui/primitives";
import { type OrderRange, useDtExchange, usdt } from "../api";

const RANGES: [OrderRange["key"], string, string][] = [
  ["24h", "24H", "Positions held in the last 24 hours"],
  ["7d", "7D", "Positions held in the last 7 days"],
  ["30d", "30D", "Positions held in the last 30 days"],
  ["custom", "Custom", "Pick a time range"],
];

/** A local time as datetime-local takes it ("2026-12-20T09:30"). */
const local = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * 24H / 7D / 30D up to now, or Custom: two local times shown inline; the range changes only once both are valid
 * (from before to), so a half-typed time never empties the page.
 */
export function RangePicker({
  value,
  onChange,
}: {
  value: OrderRange;
  onChange: (r: OrderRange) => void;
}) {
  const [draft, setDraft] = useState(() =>
    value.key === "custom"
      ? { from: value.from, to: value.to }
      : { from: local(Date.now() - 7 * 86_400_000), to: local(Date.now()) },
  );
  const bad =
    !draft.from || !draft.to || Date.parse(draft.from) >= Date.parse(draft.to);
  const edit = (k: "from" | "to", v: string) => {
    const next = { ...draft, [k]: v };
    setDraft(next);
    if (next.from && next.to && Date.parse(next.from) < Date.parse(next.to))
      onChange({ key: "custom", ...next });
  };
  // custom times sit left of the presets, so the presets keep their place at the row's end
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {value.key === "custom" && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-fg-muted">
            From
            <span className="w-[13.5rem]">
              <Input
                type="datetime-local"
                className="h-8 text-[13px] tabular-nums"
                max={draft.to || undefined}
                value={draft.from}
                onChange={(e) => edit("from", e.target.value)}
              />
            </span>
          </label>
          <label className="flex items-center gap-1.5 text-xs text-fg-muted">
            to
            <span className="w-[13.5rem]">
              <Input
                type="datetime-local"
                className="h-8 text-[13px] tabular-nums"
                min={draft.from || undefined}
                value={draft.to}
                onChange={(e) => edit("to", e.target.value)}
              />
            </span>
          </label>
          {bad && (
            <span className="text-xs text-danger-text">
              From must be before to
            </span>
          )}
        </div>
      )}
      <div
        className="inline-flex rounded-lg border border-line bg-surface p-0.5"
        role="group"
        aria-label="Time range"
      >
        {RANGES.map(([k, label, hint]) => (
          <button
            key={k}
            type="button"
            title={hint}
            aria-pressed={value.key === k}
            onClick={() =>
              onChange(
                k === "custom" ? { key: "custom", ...draft } : { key: k },
              )
            }
            className={cx(
              "rounded-md px-3 py-1 text-[13px] tabular-nums",
              value.key === k
                ? "bg-accent-soft font-medium text-accent-text"
                : "text-fg-muted hover:text-fg",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

const signed = (v: number) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${usdt(Math.abs(v))}`;
const tone = (v: number | null) =>
  v == null || v === 0
    ? "text-fg"
    : v > 0
      ? "text-success-text"
      : "text-danger-text";

function Card({
  label,
  value,
  hint,
  badge,
  emphasis,
  plain,
}: {
  label: string;
  value: number | null;
  hint: ReactNode;
  badge?: ReactNode;
  emphasis?: boolean;
  /** an amount, not a profit: no sign, no colour */
  plain?: boolean;
}) {
  return (
    <div
      className={cx(
        "card p-4",
        emphasis && "ring-1 ring-inset ring-line-strong",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-fg-muted">{label}</p>
        {badge}
      </div>
      <p
        className={cx(
          "mt-2 text-[26px] font-semibold leading-none tracking-tight tabular-nums",
          plain ? "text-fg" : tone(value),
        )}
      >
        {value == null ? "—" : plain ? usdt(value) : signed(value)}
      </p>
      <p className="mt-2 truncate text-xs text-fg-muted">{hint}</p>
    </div>
  );
}

/**
 * The range's report: total P&L (realised + unrealised, and on what was bought), realised (positions sold in the
 * range, wins / losses), unrealised (positions still held, priced live), and the USDT free on the exchange now.
 */
export function ReportCards({
  summary,
  prices,
  loading,
}: {
  summary: DtOrdersSummary | undefined;
  prices: Record<string, number> | undefined;
  loading: boolean;
}) {
  const s = summary;
  const priced = s?.open.filter((o) => prices?.[o.symbol] != null) ?? [];
  const unreal = s?.open.length
    ? priced.reduce((n, o) => n + (unrealisedPnl(o, prices![o.symbol]) ?? 0), 0)
    : s
      ? 0
      : null;
  const pricing = !!s?.open.length && priced.length < s.open.length;
  const total = s && unreal != null ? s.realisedUsdt + unreal : null;
  const ret =
    total != null && s && s.boughtUsdt > 0
      ? (total / s.boughtUsdt) * 100
      : null;
  const winRate = s && s.closed ? Math.round((s.wins / s.closed) * 100) : null;
  const ex = useDtExchange().data;
  return (
    <div
      className={cx(
        "grid gap-3 sm:grid-cols-2 lg:grid-cols-4",
        loading && !s && "opacity-60",
      )}
      aria-busy={loading}
    >
      <Card
        emphasis
        label="Total P&L"
        value={total}
        badge={
          ret != null && (
            <span
              className={cx(
                "chip tabular-nums",
                ret >= 0 ? "tone-green" : "tone-red",
              )}
            >
              {ret > 0 ? "+" : ""}
              {ret.toFixed(2)}%
            </span>
          )
        }
        hint={
          s
            ? s.boughtUsdt > 0
              ? `Realised + unrealised · on ${usdt(s.boughtUsdt)} bought`
              : "No positions in this range"
            : "Loading…"
        }
      />
      <Card
        label="Realised P&L"
        value={s ? s.realisedUsdt : null}
        badge={
          winRate != null && (
            <span
              className="chip tone-gray tabular-nums"
              title="Sold with a profit"
            >
              {winRate}% win
            </span>
          )
        }
        hint={
          s
            ? s.closed
              ? `${s.closed} sold · ${s.wins} profit / ${s.losses} loss`
              : "Nothing sold in this range"
            : "Loading…"
        }
      />
      <Card
        label="Unrealised P&L"
        value={unreal}
        badge={
          !!s?.open.length && (
            <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-fg-subtle">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
              Live
            </span>
          )
        }
        hint={
          s
            ? s.open.length
              ? `${s.open.length} held · at the price now, after fees${pricing ? " (pricing…)" : ""}`
              : "Nothing held"
            : "Loading…"
        }
      />
      <Card
        plain
        label="Available USDT"
        value={ex?.configured ? ex.usdtFree : null}
        badge={
          ex?.configured && (
            <span
              className={cx("chip", ex.ok ? "tone-gray" : "tone-red")}
              title={ex.error ?? undefined}
            >
              {ex.ok
                ? ex.exchange === "bingx"
                  ? "BingX"
                  : "Binance"
                : "Error"}
            </span>
          )
        }
        hint={
          !ex
            ? "Loading…"
            : !ex.configured
              ? "Exchange not connected"
              : `Free now · ${usdt(ex.usdtLocked)} locked in orders`
        }
      />
    </div>
  );
}
