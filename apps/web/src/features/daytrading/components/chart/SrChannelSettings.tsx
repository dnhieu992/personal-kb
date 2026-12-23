import {
  SR_DEFAULTS,
  SR_LIMITS,
  type SrChannelOptions,
  type SrSource,
} from "@pkb/contracts";
import { useEffect, useState } from "react";
import { Button, cx, Input, Select } from "@/shared/ui/primitives";
import { SR_COLORS, type SrColors } from "./sr-channel-primitive";

/** The chart's SR channel indicator: on or off, its inputs and colours. A view preference, kept in this browser. */
export interface SrPrefs {
  on: boolean;
  opts: SrChannelOptions;
  colors: SrColors;
}

const KEY = "pkb.dt.chart.srchannel";
const DEFAULT_PREFS: SrPrefs = { on: true, opts: SR_DEFAULTS, colors: SR_COLORS };

const clamp = (v: unknown, k: keyof typeof SR_LIMITS) => {
  const n = Number(v);
  const { min, max } = SR_LIMITS[k];
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : SR_DEFAULTS[k];
};
const hex = (v: unknown, d: string) =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d;

/** Whatever was stored, made valid (missing or bad values fall back to the defaults). */
function clean(raw: unknown): SrPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<SrPrefs>;
  const o = (r.opts ?? {}) as Partial<Record<keyof SrChannelOptions, unknown>>;
  const c = (r.colors ?? {}) as Partial<Record<keyof SrColors, unknown>>;
  return {
    on: typeof r.on === "boolean" ? r.on : DEFAULT_PREFS.on,
    opts: {
      pivotPeriod: clamp(o.pivotPeriod, "pivotPeriod"),
      source: o.source === "close-open" ? "close-open" : "high-low",
      maxWidthPct: clamp(o.maxWidthPct, "maxWidthPct"),
      minStrength: clamp(o.minStrength, "minStrength"),
      maxNumber: clamp(o.maxNumber, "maxNumber"),
      loopback: clamp(o.loopback, "loopback"),
    },
    colors: {
      resistance: hex(c.resistance, SR_COLORS.resistance),
      support: hex(c.support, SR_COLORS.support),
      inside: hex(c.inside, SR_COLORS.inside),
    },
  };
}

export function useSrPrefs(): [SrPrefs, (p: SrPrefs) => void] {
  const [prefs, setPrefs] = useState<SrPrefs>(DEFAULT_PREFS);
  useEffect(() => {
    try {
      const s = localStorage.getItem(KEY);
      if (s) setPrefs(clean(JSON.parse(s)));
    } catch {
      /* unreadable: keep the defaults */
    }
  }, []);
  const save = (p: SrPrefs) => {
    const v = clean(p);
    setPrefs(v);
    try {
      localStorage.setItem(KEY, JSON.stringify(v));
    } catch {
      /* private mode: this session only */
    }
  };
  return [prefs, save];
}

const FIELDS: { k: keyof typeof SR_LIMITS; label: string; hint: string }[] = [
  { k: "pivotPeriod", label: "Pivot Period", hint: "Bars each side of a pivot high / low" },
  { k: "maxWidthPct", label: "Maximum Channel Width %", hint: "Widest channel, as % of the last 300 bars' range" },
  { k: "minStrength", label: "Minimum Strength", hint: "Pivot points a channel needs" },
  { k: "maxNumber", label: "Maximum Number of S/R", hint: "Channels drawn, strongest first" },
  { k: "loopback", label: "Loopback Period", hint: "Bars back that pivots and touches count for" },
];
const COLOR_FIELDS: { k: keyof SrColors; label: string }[] = [
  { k: "resistance", label: "Resistance Color" },
  { k: "support", label: "Support Color" },
  { k: "inside", label: "Color When Price in Channel" },
];

/** TradingView's settings box for the indicator: inputs, colours, Defaults / Cancel / Ok. */
export function SrChannelSettings({
  value,
  onSave,
  onClose,
}: {
  value: SrPrefs;
  onSave: (p: SrPrefs) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<SrPrefs>(value);
  const [tab, setTab] = useState<"inputs" | "style">("inputs");
  const setOpt = (k: keyof SrChannelOptions, v: number | SrSource) =>
    setDraft((d) => ({ ...d, opts: { ...d.opts, [k]: v } }));
  const row = "flex items-center justify-between gap-4";

  return (
    <div
      role="dialog"
      aria-label="SR channel settings"
      className="absolute right-2 top-2 z-20 flex max-h-[calc(100%-1rem)] w-[min(360px,calc(100%-1rem))] flex-col rounded-lg border border-line bg-surface shadow-xl"
    >
      <div className="flex items-center justify-between px-4 pt-3">
        <h3 className="text-sm font-semibold">SRchannel</h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-fg-subtle hover:bg-muted hover:text-fg"
          aria-label="Close settings"
        >
          ✕
        </button>
      </div>
      <div className="flex gap-4 border-b border-line px-4 text-[13px]" role="tablist">
        {(
          [
            ["inputs", "Inputs"],
            ["style", "Style"],
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cx(
              "-mb-px border-b-2 py-2 font-medium",
              tab === t ? "border-accent text-fg" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-3 overflow-y-auto px-4 py-3 text-[13px]">
        {tab === "inputs" ? (
          <>
            {FIELDS.slice(0, 1).map((f) => (
              <NumberRow key={f.k} f={f} v={draft.opts[f.k]} onChange={(v) => setOpt(f.k, v)} />
            ))}
            <label className={row} title="High/Low: pivots from the wicks · Close/Open: from the candle bodies">
              <span>Source</span>
              <Select
                className="w-32"
                value={draft.opts.source}
                onChange={(e) => setOpt("source", e.target.value as SrSource)}
              >
                <option value="high-low">High/Low</option>
                <option value="close-open">Close/Open</option>
              </Select>
            </label>
            {FIELDS.slice(1).map((f) => (
              <NumberRow key={f.k} f={f} v={draft.opts[f.k]} onChange={(v) => setOpt(f.k, v)} />
            ))}
          </>
        ) : (
          COLOR_FIELDS.map((f) => (
            <label key={f.k} className={row}>
              <span>{f.label}</span>
              <input
                type="color"
                value={draft.colors[f.k]}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, colors: { ...d.colors, [f.k]: e.target.value } }))
                }
                className="h-8 w-12 cursor-pointer rounded border border-line bg-surface p-0.5"
              />
            </label>
          ))
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setDraft({ ...draft, opts: SR_DEFAULTS, colors: SR_COLORS })}
        >
          Defaults
        </Button>
        <span className="flex gap-2">
          <Button size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onSave({ ...draft, on: true });
              onClose();
            }}
          >
            Ok
          </Button>
        </span>
      </div>
    </div>
  );
}

function NumberRow({
  f,
  v,
  onChange,
}: {
  f: (typeof FIELDS)[number];
  v: number;
  onChange: (v: number) => void;
}) {
  const { min, max, step } = SR_LIMITS[f.k];
  return (
    <label className="flex items-center justify-between gap-4" title={f.hint}>
      <span>{f.label}</span>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={step}
        value={v}
        onChange={(e) => onChange(Number(e.target.value))}
        className="!w-24 text-right tabular-nums"
      />
    </label>
  );
}
