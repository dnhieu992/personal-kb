import type { DtPlan } from "@pkb/contracts";
import { useState } from "react";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Button, cx } from "@/shared/ui/primitives";
import { formatPx, formatR, vnTime } from "../api";
import { Chip } from "./Chip";

export const RISK: Record<string, { label: string; tone: string }> = {
  safe: { label: "Safe", tone: "tone-green" },
  medium: { label: "Medium", tone: "tone-sky" },
  risk: { label: "Risk", tone: "tone-orange" },
  high_risk: { label: "High risk", tone: "tone-red" },
};

const CONFIDENCE: Record<number, { label: string; tone: string }> = {
  1: { label: "Low", tone: "tone-orange" },
  2: { label: "Medium", tone: "tone-sky" },
  3: { label: "High", tone: "tone-green" },
};

/** How the signal played out on real prices (dry-run grading), not an order. */
const RESULT: Record<string, { label: string; tone: string }> = {
  open: { label: "Live", tone: "tone-sky" },
  tp: { label: "TP hit", tone: "tone-green" },
  sl: { label: "SL hit", tone: "tone-red" },
  expired: { label: "Expired", tone: "tone-amber" },
  not_filled: { label: "Not filled", tone: "tone-gray" },
};

const coin = (s: string) => s.replace(/USDT$/, "");
const day = (iso: string) => vnTime(iso).slice(0, 5);
const ORDER_HINT = "Placing real orders needs exchange keys (phase 3)";

function NoteDialog({ plan, onClose }: { plan: DtPlan; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-3 p-5">
        <div className="flex items-center gap-2 pr-8">
          <h2 className="text-base font-semibold">{coin(plan.symbol)}</h2>
          <Chip map={RISK} k={plan.risk} />
          <Chip map={RESULT} k={plan.outcome ?? "open"} />
        </div>
        <p className="whitespace-pre-line text-sm leading-relaxed">
          {plan.rationale || "No note."}
        </p>
        <p className="text-xs text-fg-subtle">
          Valid {vnTime(plan.validFrom)} → {vnTime(plan.validTo)} (Vietnam time)
          {plan.exitPrice != null && ` · exit ${formatPx(plan.exitPrice)}`}
        </p>
      </div>
    </Dialog>
  );
}

/** The agent's signals (limit buys it found a setup for): a row per signal; its note opens in a dialog. */
export function SignalsTable({ plans }: { plans: DtPlan[] }) {
  const [note, setNote] = useState<DtPlan | null>(null);
  const noteButton = (p: DtPlan) => (
    <button
      type="button"
      onClick={() => setNote(p)}
      className="rounded p-1.5 text-fg-subtle hover:bg-muted hover:text-fg"
      aria-label={`Note for ${coin(p.symbol)}`}
      title="Note"
    >
      <Icon name="note" className="h-4 w-4" />
    </button>
  );
  const orderButton = (
    <span title={ORDER_HINT}>
      <Button size="sm" disabled aria-label={ORDER_HINT}>
        Order
      </Button>
    </span>
  );
  const th = "px-4 py-2.5";
  const num = "px-4 py-3 text-right tabular-nums";
  return (
    <>
      {/* Phones: one card per signal, nothing to scroll sideways. */}
      <div className="space-y-2 md:hidden">
        {plans.map((p) => (
          <div key={p.id} className="card p-3">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{coin(p.symbol)}</span>
              <span className="text-xs text-fg-subtle">{day(p.validFrom)}</span>
              <Chip map={RISK} k={p.risk} />
              <span className="flex-1" />
              <Chip map={RESULT} k={p.outcome ?? "open"} />
              {p.rMultiple !== null && (
                <span className="text-xs tabular-nums">
                  {formatR(p.rMultiple)}
                </span>
              )}
              {noteButton(p)}
            </div>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
              <div>
                <dt className="text-fg-subtle">Limit buy</dt>
                <dd className="font-medium tabular-nums">
                  {formatPx(p.entry)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-subtle">Take profit</dt>
                <dd className="tabular-nums text-success-text">
                  {formatPx(p.tp)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-subtle">Stop loss</dt>
                <dd className="tabular-nums text-danger-text">
                  {formatPx(p.sl)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-subtle">R:R</dt>
                <dd className="tabular-nums">{p.rr?.toFixed(2) ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-fg-subtle">Confidence</dt>
                <dd>
                  <Chip map={CONFIDENCE} k={p.indicators.confidence} />
                </dd>
              </div>
              <div className="flex items-end justify-end">{orderButton}</div>
            </dl>
          </div>
        ))}
      </div>
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
            <tr>
              <th className={th}>Day</th>
              <th className={th}>Coin</th>
              <th className={th}>Risk</th>
              <th className={cx(th, "text-right")}>Limit buy</th>
              <th className={cx(th, "text-right")}>Take profit</th>
              <th className={cx(th, "text-right")}>Stop loss</th>
              <th className={cx(th, "text-right")}>R:R</th>
              <th className={th}>Confidence</th>
              <th className={th}>Result</th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {plans.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-0">
                <td className="whitespace-nowrap px-4 py-3 text-fg-muted">
                  {day(p.validFrom)}
                </td>
                <td className="px-4 py-3 font-semibold">{coin(p.symbol)}</td>
                <td className="px-4 py-3">
                  <Chip map={RISK} k={p.risk} />
                </td>
                <td className={cx(num, "font-medium")}>{formatPx(p.entry)}</td>
                <td className={cx(num, "text-success-text")}>
                  {formatPx(p.tp)}
                </td>
                <td className={cx(num, "text-danger-text")}>
                  {formatPx(p.sl)}
                </td>
                <td className={num}>{p.rr?.toFixed(2) ?? "—"}</td>
                <td className="px-4 py-3">
                  <Chip map={CONFIDENCE} k={p.indicators.confidence} />
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <Chip map={RESULT} k={p.outcome ?? "open"} />
                  {p.rMultiple !== null && (
                    <span className="ml-2 text-xs tabular-nums">
                      {formatR(p.rMultiple)}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right">
                  <span className="inline-flex items-center gap-1">
                    {noteButton(p)}
                    {orderButton}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {note && <NoteDialog plan={note} onClose={() => setNote(null)} />}
    </>
  );
}
