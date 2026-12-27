import type { DtSizeRow } from "@pkb/contracts";
import { errorMessage } from "@/shared/http";
import { Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { RISK } from "./SignalDialogs";

/** Pieces shared by the Setup tab and the coin settings dialog: the four risk-level size inputs and a card section. */

export const LEVELS: (keyof DtSizeRow)[] = [
  "safe",
  "medium",
  "risk",
  "high_risk",
];
export const ZERO: DtSizeRow = { safe: 0, medium: 0, risk: 0, high_risk: 0 };
export const onError = (e: unknown) => toast(errorMessage(e), "error");

export type Draft = Record<keyof DtSizeRow, string>;
export const toDraft = (r: DtSizeRow): Draft => ({
  safe: String(r.safe),
  medium: String(r.medium),
  risk: String(r.risk),
  high_risk: String(r.high_risk),
});
export const fromDraft = (d: Draft): DtSizeRow | null => {
  const r = {
    safe: Number(d.safe),
    medium: Number(d.medium),
    risk: Number(d.risk),
    high_risk: Number(d.high_risk),
  };
  return Object.values(r).every((v) => Number.isFinite(v) && v >= 0) &&
    Object.values(d).every((v) => v.trim() !== "")
    ? r
    : null;
};

export function RowInputs({
  draft,
  onChange,
  label,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  label: string;
}) {
  return (
    <>
      {LEVELS.map((k) => (
        <Input
          key={k}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={draft[k]}
          onChange={(e) => onChange({ ...draft, [k]: e.target.value })}
          aria-label={`${label}: ${RISK[k].label} (USDT)`}
          className="min-w-0 text-right tabular-nums"
        />
      ))}
    </>
  );
}

export function Section({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: string;
  /** a button on the right of the title */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {hint && <p className="mt-0.5 text-xs text-fg-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
