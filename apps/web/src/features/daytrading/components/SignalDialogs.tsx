import type { DtOrder, DtSignal } from "@pkb/contracts";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert, Loading } from "@/shared/ui/kit";
import { coin, formatPx, useDtSignal } from "../api";
import { Chip } from "./Chip";
import { SignalChart } from "./SignalChart";
import { STAGE, stageOf, SwingPlan, VERDICT } from "./SwingPlan";

/** Claude's review of a swing setup, or the risk level of any other signal. */
function ReviewChip({ s }: { s: DtSignal }) {
  const v = s.swing && VERDICT[s.swing.verdict];
  if (!v) return <Chip map={RISK} k={s.risk} />;
  return (
    <span className={`chip whitespace-nowrap ${v.tone}`} title={v.hint}>
      Claude: {v.label}
    </span>
  );
}

export const RISK: Record<string, { label: string; tone: string }> = {
  safe: { label: "Safe", tone: "tone-green" },
  medium: { label: "Medium", tone: "tone-sky" },
  risk: { label: "Risk", tone: "tone-orange" },
  high_risk: { label: "High risk", tone: "tone-red" },
};

/**
 * A setup in full: for a swing one, why the rules gave it and its plan step by step, then the agent's note; the 30m
 * chart with entry / TP / SL drawn (for an order, its own fill and exit).
 */
export function ChartDialog({
  signalId,
  order,
  onClose,
}: {
  signalId: string;
  order?: DtOrder;
  onClose: () => void;
}) {
  const q = useDtSignal(signalId);
  const s = q.data;
  const end = order?.closedAt ?? s?.validTo;
  return (
    <Dialog open onClose={onClose} wide>
      <div className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <h2 className="text-base font-semibold">
            {s ? coin(s.symbol) : "Chart"}
          </h2>
          {s && <ReviewChip s={s} />}
          {s && !order && (
            <span
              className={`chip ${STAGE[stageOf(s)].tone}`}
              title={STAGE[stageOf(s)].hint}
            >
              {STAGE[stageOf(s)].label}
            </span>
          )}
          {s && (
            <span className="text-xs text-fg-subtle">
              Buy {formatPx(order?.price ?? s.entry)} · TP {formatPx(s.tp)} · SL{" "}
              {formatPx(s.sl)} · R:R {s.rr.toFixed(2)}
            </span>
          )}
        </div>
        {q.isLoading ? (
          <Loading />
        ) : q.error || !s ? (
          <Alert>Could not load the chart: {errorMessage(q.error)}</Alert>
        ) : (
          <>
            {s.swing && <SwingPlan s={s} swing={s.swing} />}
            {s.swing && s.rationale && (
              <div>
                <p className="eyebrow">The agent&apos;s note</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-fg-secondary">
                  {s.rationale}
                </p>
              </div>
            )}
            <SignalChart
              symbol={s.symbol}
              candles={s.chart}
              setup={{
                entry: order?.price ?? s.entry,
                tp: s.tp,
                sl: s.sl,
                from: Date.parse(order?.createdAt ?? s.validFrom),
                to: Date.parse(end ?? s.validTo),
                exit:
                  order?.exitPrice != null && order.closedAt
                    ? { at: Date.parse(order.closedAt), price: order.exitPrice }
                    : null,
              }}
            />
            {Object.keys(s.analysis).length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-fg-muted">
                  {s.swing ? "Raw data of the setup" : "What the agent saw"}
                </summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-subtle p-3">
                  {JSON.stringify(s.analysis, null, 2)}
                </pre>
              </details>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
