import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { dtApi, useDtMutation, useDtSetup } from "../api";
import {
  fromDraft,
  LEVELS,
  onError,
  RowInputs,
  toDraft,
  type Draft,
} from "./setup-parts";
import { RISK } from "./SignalDialogs";

/**
 * The global order sizes: the most USDT one order may use by risk level (the fallback of every coin without its own
 * sizes), and the most USDT in open orders on any one coin.
 */
export function GlobalSizesDialog({ onClose }: { onClose: () => void }) {
  const q = useDtSetup();
  const putGlobal = useDtMutation(dtApi.putGlobal);
  const [g, setG] = useState<Draft | null>(null);
  const [max, setMax] = useState<string | null>(null);
  const data = q.data;
  const draft = g ?? (data ? toDraft(data.global.row) : null);
  const maxShown = max ?? (data ? String(data.global.maxOpenUsdt) : "");
  const row = draft ? fromDraft(draft) : null;
  const maxN = Number(maxShown);
  const maxOk = maxShown.trim() !== "" && Number.isFinite(maxN) && maxN >= 0;

  return (
    <Dialog open onClose={onClose}>
      <form
        className="space-y-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!row || !maxOk) return;
          putGlobal.mutate(
            { row, maxOpenUsdt: maxN },
            { onSuccess: () => (toast("Saved"), onClose()), onError },
          );
        }}
      >
        <div className="pr-8">
          <h2 className="text-base font-semibold">Order size · global</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Applies to every order (yours, the agent&apos;s, limit buys) on a
            coin without its own sizes.
          </p>
        </div>
        {q.isLoading ? (
          <Loading />
        ) : !data || !draft ? (
          <Alert>Could not load the size setup: {errorMessage(q.error)}</Alert>
        ) : (
          <>
            <section className="space-y-2 rounded-xl border border-line p-4">
              <p className="text-xs font-medium text-fg-muted">
                Most USDT per order, by risk level
              </p>
              <div className="grid grid-cols-4 gap-2">
                {LEVELS.map((k) => (
                  <span
                    key={k}
                    className="text-right text-2xs font-semibold uppercase tracking-wider text-fg-subtle"
                  >
                    {RISK[k].label}
                  </span>
                ))}
                <RowInputs draft={draft} onChange={setG} label="Global" />
              </div>
              <p className="text-xs text-fg-subtle">
                0 turns that risk level off.
              </p>
            </section>
            <section className="space-y-2 rounded-xl border border-line p-4">
              <label
                htmlFor="dt-max-open"
                className="block text-xs font-medium text-fg-muted"
              >
                Most USDT in open orders, per coin
              </label>
              <div className="relative">
                <Input
                  id="dt-max-open"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={maxShown}
                  onChange={(e) => setMax(e.target.value)}
                  className="pr-14 text-right tabular-nums"
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-fg-subtle">
                  USDT
                </span>
              </div>
              <p className="text-xs text-fg-subtle">
                Each coin on its own: its waiting and held orders placed here
                count, other coins and positions bought by hand on the exchange
                do not.
                {maxN === 0 && row && LEVELS.some((k) => row[k] > 0) && (
                  <span className="block text-danger-text">
                    0 blocks every order: set the USDT you allow in open
                    orders on one coin.
                  </span>
                )}
              </p>
            </section>
          </>
        )}
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!row || !maxOk || putGlobal.isPending}
          >
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
