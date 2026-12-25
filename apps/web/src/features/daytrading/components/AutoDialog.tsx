import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert } from "@/shared/ui/kit";
import { Button, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { coin, dtApi, useAgentTokens, useDtMutation } from "../api";

/** Switches a coin over to Claude with a budget, changes the budget, or takes the coin back. */
export function AutoDialog({
  symbol,
  budget,
  onClose,
}: {
  symbol: string;
  /** the budget while it is on; null = off */
  budget: number | null;
  onClose: () => void;
}) {
  const on = budget !== null;
  const name = coin(symbol);
  const [value, setValue] = useState(budget === null ? "" : String(budget));
  const n = Number(value);
  const set = useDtMutation(dtApi.autoSet);
  const tokens = useAgentTokens();
  // the agent can only place orders with a token made with the trade scope
  const noToken =
    tokens.data &&
    !tokens.data.some(
      (t) => !t.revokedAt && t.scopes.includes("daytrading:trade"),
    );
  const send = (v: Parameters<typeof dtApi.autoSet>[0], done: string) =>
    set.mutate(v, {
      onSuccess: () => {
        toast(done);
        onClose();
      },
      onError: (e) => toast(errorMessage(e), "error"),
    });

  return (
    <Dialog open onClose={onClose}>
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (n > 0)
            send(
              { symbol, on: true, budgetUsdt: n },
              on ? "Budget changed" : `Claude now trades ${name}`,
            );
        }}
      >
        <div className="pr-8">
          <h2 className="text-base font-semibold">
            {on ? `Claude trades ${name}` : `Let Claude trade ${name}?`}
          </h2>
          <p className="mt-1 text-sm text-fg-muted">
            Claude decides on its own, with <strong>real money</strong> and
            without asking you: it places limit buys (and DCA), moves the take
            profit, and sells, at a loss too when it thinks the trade is broken.
          </p>
        </div>
        {noToken && (
          <Alert>
            No agent token may place orders yet. Create one in Agent tokens with
            &quot;trade&quot; ticked, and put its file into studio-hq.
          </Alert>
        )}
        <label className="block space-y-1">
          <span className="text-xs font-medium text-fg-muted">
            Budget for {name}, USDT
          </span>
          <Input
            type="number"
            inputMode="decimal"
            min={1}
            step="any"
            required
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <ul className="list-disc space-y-1 pl-5 text-xs text-fg-muted">
          <li>
            All its buys on {name} together never pass this. A loss takes from
            it, a profit does not add to it.
          </li>
          <li>It never touches the orders you placed yourself.</li>
          <li>
            It looks three times a day, and when a price moves unusually or one
            of its orders fills. When your Mac is off it does not look; the take
            profits stay on the exchange.
          </li>
        </ul>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          {on && (
            <Button
              type="button"
              variant="danger"
              disabled={set.isPending}
              title="Its waiting buys are cancelled; what it holds stays, with its take profit, for you to manage"
              onClick={() =>
                send({ symbol, on: false }, `Claude no longer trades ${name}`)
              }
            >
              Switch off
            </Button>
          )}
          <span className="flex-1" />
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={set.isPending || !(n > 0) || n === budget}
          >
            {on ? "Change budget" : "Switch on"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
