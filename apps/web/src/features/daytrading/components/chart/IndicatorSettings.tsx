import {
  RSI_DEFAULTS,
  RSI_LIMITS,
  RSI_MA_TYPES,
  RSI_SOURCES,
  UT_BOT_DEFAULTS,
  UT_BOT_LIMITS,
  VOLUME_DEFAULTS,
  VOLUME_LIMITS,
  type RsiMaType,
  type RsiOptions,
  type RsiSource,
  type UtBotOptions,
  type VolumeMaType,
  type VolumeOptions,
} from "@pkb/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { Button, cx, Input, Select } from "@/shared/ui/primitives";

/**
 * The coin chart's RSI, Volume and UT Bot indicators: on or off, inputs and colours (view preferences, kept in this browser
 * like the theme), and TradingView-like settings boxes for them.
 */

/** A view preference kept in this browser; whatever was stored is made valid by `clean`. */
function useStoredPrefs<T>(key: string, defaults: T, clean: (raw: unknown) => T): [T, (p: T) => void] {
  const [prefs, setPrefs] = useState<T>(defaults);
  useEffect(() => {
    try {
      const s = localStorage.getItem(key);
      if (s) setPrefs(clean(JSON.parse(s)));
    } catch {
      /* unreadable: keep the defaults */
    }
  }, [key, clean]);
  const save = (p: T) => {
    const v = clean(p);
    setPrefs(v);
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* private mode: this session only */
    }
  };
  return [prefs, save];
}

const num = (v: unknown, lim: { min: number; max: number; step: number }, d: number) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return d;
  const r = lim.step >= 1 ? Math.round(n) : Math.round(n / lim.step) * lim.step;
  return Math.min(lim.max, Math.max(lim.min, Number(r.toFixed(4))));
};
const hex = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T =>
  all.includes(v as T) ? (v as T) : d;
const obj = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, unknown>;

// ---------- RSI ----------

export interface RsiColors {
  rsi: string;
  ma: string;
  bands: string;
}
export interface RsiPrefs {
  on: boolean;
  opts: RsiOptions;
  colors: RsiColors;
}
export const RSI_COLORS: RsiColors = { rsi: "#7e57c2", ma: "#f7c52b", bands: "#089981" };
const RSI_PREFS: RsiPrefs = { on: true, opts: RSI_DEFAULTS, colors: RSI_COLORS };

function cleanRsi(raw: unknown): RsiPrefs {
  const r = obj(raw);
  const o = obj(r.opts);
  const c = obj(r.colors);
  return {
    on: bool(r.on, RSI_PREFS.on),
    opts: {
      length: num(o.length, RSI_LIMITS.length, RSI_DEFAULTS.length),
      source: oneOf(o.source, RSI_SOURCES, RSI_DEFAULTS.source),
      divergence: bool(o.divergence, RSI_DEFAULTS.divergence),
      maType: oneOf(o.maType, RSI_MA_TYPES, RSI_DEFAULTS.maType),
      maLength: num(o.maLength, RSI_LIMITS.maLength, RSI_DEFAULTS.maLength),
      bbMult: num(o.bbMult, RSI_LIMITS.bbMult, RSI_DEFAULTS.bbMult),
    },
    colors: { rsi: hex(c.rsi, RSI_COLORS.rsi), ma: hex(c.ma, RSI_COLORS.ma), bands: hex(c.bands, RSI_COLORS.bands) },
  };
}
export const useRsiPrefs = () => useStoredPrefs("pkb.dt.chart.rsi", RSI_PREFS, cleanRsi);

const SOURCE_LABEL: Record<RsiSource, string> = {
  close: "Close",
  open: "Open",
  high: "High",
  low: "Low",
  hl2: "(H + L)/2",
  hlc3: "(H + L + C)/3",
  ohlc4: "(O + H + L + C)/4",
};
const MA_LABEL: Record<RsiMaType, string> = {
  none: "None",
  sma: "SMA",
  "sma-bb": "SMA + Bollinger Bands",
  ema: "EMA",
  smma: "SMMA (RMA)",
  wma: "WMA",
};

export function RsiSettings({ value, onSave, onClose }: { value: RsiPrefs; onSave: (p: RsiPrefs) => void; onClose: () => void }) {
  const [d, setD] = useState(value);
  const set = <K extends keyof RsiOptions>(k: K, v: RsiOptions[K]) => setD((x) => ({ ...x, opts: { ...x.opts, [k]: v } }));
  const color = (k: keyof RsiColors, v: string) => setD((x) => ({ ...x, colors: { ...x.colors, [k]: v } }));
  return (
    <SettingsPanel
      title="RSI"
      onDefaults={() => setD({ ...d, opts: RSI_DEFAULTS, colors: RSI_COLORS })}
      onClose={onClose}
      onOk={() => (onSave({ ...d, on: true }), onClose())}
      inputs={
        <>
          <Heading>RSI settings</Heading>
          <NumRow label="RSI Length" v={d.opts.length} lim={RSI_LIMITS.length} onChange={(v) => set("length", v)} />
          <SelectRow label="Source" v={d.opts.source} options={RSI_SOURCES} names={SOURCE_LABEL} onChange={(v) => set("source", v)} />
          <CheckRow
            label="Calculate Divergence"
            hint="Regular divergences between two RSI pivots (5 bars each side, 5 to 60 bars apart)"
            v={d.opts.divergence}
            onChange={(v) => set("divergence", v)}
          />
          <Heading>Smoothing</Heading>
          <SelectRow label="Type" v={d.opts.maType} options={RSI_MA_TYPES} names={MA_LABEL} onChange={(v) => set("maType", v)} />
          <NumRow
            label="Length"
            v={d.opts.maLength}
            lim={RSI_LIMITS.maLength}
            disabled={d.opts.maType === "none"}
            onChange={(v) => set("maLength", v)}
          />
          <NumRow
            label="BB StdDev"
            hint="Used only by SMA + Bollinger Bands"
            v={d.opts.bbMult}
            lim={RSI_LIMITS.bbMult}
            disabled={d.opts.maType !== "sma-bb"}
            onChange={(v) => set("bbMult", v)}
          />
        </>
      }
      style={
        <>
          <ColorRow label="RSI" v={d.colors.rsi} onChange={(v) => color("rsi", v)} />
          <ColorRow label="RSI-based MA" v={d.colors.ma} onChange={(v) => color("ma", v)} />
          <ColorRow label="Bollinger Bands" v={d.colors.bands} onChange={(v) => color("bands", v)} />
        </>
      }
    />
  );
}

// ---------- Volume ----------

export interface VolumePrefs {
  on: boolean;
  opts: VolumeOptions;
  levelColor: string;
  levelWidth: number;
}
const LEVEL_WIDTH = { min: 1, max: 4, step: 1 };
const VOLUME_PREFS: VolumePrefs = { on: true, opts: VOLUME_DEFAULTS, levelColor: "#f9cf3a", levelWidth: 2 };

function cleanVolume(raw: unknown): VolumePrefs {
  const r = obj(raw);
  const o = obj(r.opts);
  return {
    on: bool(r.on, VOLUME_PREFS.on),
    opts: {
      length: num(o.length, VOLUME_LIMITS.length, VOLUME_DEFAULTS.length),
      maType: o.maType === "ema" ? "ema" : "sma",
      showLevels: bool(o.showLevels, VOLUME_DEFAULTS.showLevels),
      mark2x: bool(o.mark2x, VOLUME_DEFAULTS.mark2x),
      mark3x: bool(o.mark3x, VOLUME_DEFAULTS.mark3x),
    },
    levelColor: hex(r.levelColor, VOLUME_PREFS.levelColor),
    levelWidth: num(r.levelWidth, LEVEL_WIDTH, VOLUME_PREFS.levelWidth),
  };
}
export const useVolumePrefs = () => useStoredPrefs("pkb.dt.chart.volume", VOLUME_PREFS, cleanVolume);

export function VolumeSettings({
  value,
  onSave,
  onClose,
}: {
  value: VolumePrefs;
  onSave: (p: VolumePrefs) => void;
  onClose: () => void;
}) {
  const [d, setD] = useState(value);
  const set = <K extends keyof VolumeOptions>(k: K, v: VolumeOptions[K]) => setD((x) => ({ ...x, opts: { ...x.opts, [k]: v } }));
  return (
    <SettingsPanel
      title="Volume"
      onDefaults={() => setD({ ...VOLUME_PREFS, on: d.on })}
      onClose={onClose}
      onOk={() => (onSave({ ...d, on: true }), onClose())}
      inputs={
        <>
          <Heading>Volume properties</Heading>
          <NumRow label="Average" v={d.opts.length} lim={VOLUME_LIMITS.length} onChange={(v) => set("length", v)} />
          <SelectRow<VolumeMaType>
            label="Average Type"
            v={d.opts.maType}
            options={["sma", "ema"]}
            names={{ sma: "Simple", ema: "Exponential" }}
            onChange={(v) => set("maType", v)}
          />
          <Heading>Levels</Heading>
          <CheckRow
            label="Show Levels"
            hint="Lines at 1×, 2× and 3× the average volume"
            v={d.opts.showLevels}
            onChange={(v) => set("showLevels", v)}
          />
          <Heading>Marks</Heading>
          <CheckRow label="Mark 2× volume bars" v={d.opts.mark2x} onChange={(v) => set("mark2x", v)} />
          <CheckRow label="Mark 3× volume bars" v={d.opts.mark3x} onChange={(v) => set("mark3x", v)} />
        </>
      }
      style={
        <>
          <ColorRow label="Color of Levels" v={d.levelColor} onChange={(v) => setD((x) => ({ ...x, levelColor: v }))} />
          <NumRow label="Width of Levels" v={d.levelWidth} lim={LEVEL_WIDTH} onChange={(v) => setD((x) => ({ ...x, levelWidth: v }))} />
        </>
      }
    />
  );
}

// ---------- UT Bot ----------

export interface UtBotPrefs {
  on: boolean;
  opts: UtBotOptions;
  labels: boolean;
  colors: { up: string; down: string };
}
const UT_BOT_PREFS: UtBotPrefs = {
  on: true,
  opts: UT_BOT_DEFAULTS,
  labels: true,
  colors: { up: "#089981", down: "#f23645" },
};

function cleanUtBot(raw: unknown): UtBotPrefs {
  const r = obj(raw);
  const o = obj(r.opts);
  const c = obj(r.colors);
  return {
    on: bool(r.on, UT_BOT_PREFS.on),
    opts: {
      key: num(o.key, UT_BOT_LIMITS.key, UT_BOT_DEFAULTS.key),
      atrLength: num(o.atrLength, UT_BOT_LIMITS.atrLength, UT_BOT_DEFAULTS.atrLength),
    },
    labels: bool(r.labels, UT_BOT_PREFS.labels),
    colors: { up: hex(c.up, UT_BOT_PREFS.colors.up), down: hex(c.down, UT_BOT_PREFS.colors.down) },
  };
}
export const useUtBotPrefs = () => useStoredPrefs("pkb.dt.chart.utbot", UT_BOT_PREFS, cleanUtBot);

export function UtBotSettings({
  value,
  onSave,
  onClose,
}: {
  value: UtBotPrefs;
  onSave: (p: UtBotPrefs) => void;
  onClose: () => void;
}) {
  const [d, setD] = useState(value);
  const set = (k: keyof UtBotOptions, v: number) => setD((x) => ({ ...x, opts: { ...x.opts, [k]: v } }));
  const color = (k: "up" | "down", v: string) => setD((x) => ({ ...x, colors: { ...x.colors, [k]: v } }));
  return (
    <SettingsPanel
      title="UT Bot"
      onDefaults={() => setD({ ...UT_BOT_PREFS, on: d.on })}
      onClose={onClose}
      onOk={() => (onSave({ ...d, on: true }), onClose())}
      inputs={
        <>
          <NumRow
            label="Key Value (sensitivity)"
            hint="How many ATRs the stop trails the price by: smaller = closer, more signals"
            v={d.opts.key}
            lim={UT_BOT_LIMITS.key}
            onChange={(v) => set("key", v)}
          />
          <NumRow label="ATR Period" v={d.opts.atrLength} lim={UT_BOT_LIMITS.atrLength} onChange={(v) => set("atrLength", v)} />
        </>
      }
      style={
        <>
          <ColorRow label="Stop, trend up" v={d.colors.up} onChange={(v) => color("up", v)} />
          <ColorRow label="Stop, trend down" v={d.colors.down} onChange={(v) => color("down", v)} />
          <CheckRow label="Buy / Sell labels" v={d.labels} onChange={(v) => setD((x) => ({ ...x, labels: v }))} />
        </>
      }
    />
  );
}

// ---------- the box ----------

/** TradingView's settings box: Inputs and Style tabs, Defaults / Cancel / Ok; over the chart's top right corner. */
export function SettingsPanel({
  title,
  inputs,
  style,
  onDefaults,
  onClose,
  onOk,
}: {
  title: string;
  inputs: ReactNode;
  style: ReactNode;
  onDefaults: () => void;
  onClose: () => void;
  onOk: () => void;
}) {
  const [tab, setTab] = useState<"inputs" | "style">("inputs");
  return (
    <div
      role="dialog"
      aria-label={`${title} settings`}
      className="absolute right-2 top-2 z-20 flex max-h-[calc(100%-1rem)] w-[min(360px,calc(100%-1rem))] flex-col rounded-lg border border-line bg-surface shadow-xl"
    >
      <div className="flex items-center justify-between px-4 pt-3">
        <h3 className="text-sm font-semibold">{title}</h3>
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
      <div className="space-y-3 overflow-y-auto px-4 py-3 text-[13px]">{tab === "inputs" ? inputs : style}</div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <Button size="sm" variant="ghost" onClick={onDefaults}>
          Defaults
        </Button>
        <span className="flex gap-2">
          <Button size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" onClick={onOk}>
            Ok
          </Button>
        </span>
      </div>
    </div>
  );
}

const ROW = "flex items-center justify-between gap-4";

function Heading({ children }: { children: ReactNode }) {
  return <p className="pt-1 text-[11px] font-medium uppercase tracking-wide text-fg-subtle first:pt-0">{children}</p>;
}

function NumRow({
  label,
  hint,
  v,
  lim,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  v: number;
  lim: { min: number; max: number; step: number };
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className={cx(ROW, disabled && "opacity-50")} title={hint}>
      <span>{label}</span>
      <Input
        type="number"
        inputMode="decimal"
        min={lim.min}
        max={lim.max}
        step={lim.step}
        value={v}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="!w-24 text-right tabular-nums"
      />
    </label>
  );
}

function SelectRow<T extends string>({
  label,
  v,
  options,
  names,
  onChange,
}: {
  label: string;
  v: T;
  options: readonly T[];
  names: Record<T, string>;
  onChange: (v: T) => void;
}) {
  return (
    <label className={ROW}>
      <span>{label}</span>
      <Select className="!w-44" value={v} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {names[o]}
          </option>
        ))}
      </Select>
    </label>
  );
}

function CheckRow({ label, hint, v, onChange }: { label: string; hint?: string; v: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2" title={hint}>
      <input type="checkbox" checked={v} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
      <span>{label}</span>
    </label>
  );
}

function ColorRow({ label, v, onChange }: { label: string; v: string; onChange: (v: string) => void }) {
  return (
    <label className={ROW}>
      <span>{label}</span>
      <input
        type="color"
        value={v}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-12 cursor-pointer rounded border border-line bg-surface p-0.5"
      />
    </label>
  );
}
