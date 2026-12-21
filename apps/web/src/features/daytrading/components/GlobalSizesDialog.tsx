import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button } from "@/shared/ui/primitives";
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
 * The global order sizes: the default USDT of an order by risk level, for every coin without its own sizes. A default
 * only fills the size in; any amount can be typed when ordering.
 */
export function GlobalSizesDialog({ onClose }: { onClose: () => void }) {
  const q = useDtSetup();
  const putGlobal = useDtMutation(dtApi.putGlobal);
  const [g, setG] = useState<Draft | null>(null);
  const data = q.data;
  const draft = g ?? (data ? toDraft(data.global.row) : null);
  const row = draft ? fromDraft(draft) : null;

  return (
    <Dialog open onClose={onClose}>
      <form
        className="space-y-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!row) return;
          putGlobal.mutate(
            { row },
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
                Default USDT per order, by risk level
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
                Only fills the size in; any amount can be typed when ordering. 0
                = no default.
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
            disabled={!row || putGlobal.isPending}
          >
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
