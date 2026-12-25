import {
  type DtAutoDecision,
  type DtOrder,
  unrealisedPnl,
} from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  coin,
  dtApi,
  formatPx,
  useDtAuto,
  useDtMutation,
  useDtPrices,
  usdt,
  vnTime,
} from "../api";
import { AutoDialog } from "./AutoDialog";
import { CoinName } from "./chart/CoinName";
import { Chip } from "./Chip";
import { pnl, REASON, tone } from "./order-format";

const ACTION: Record<string, { label: string; tone: string }> = {
  buy: { label: "Buy", tone: "tone-green" },
  cancel: { label: "Cancel buy", tone: "tone-gray" },
  exits: { label: "Move TP / SL", tone: "tone-sky" },
  sell: { label: "Sell", tone: "tone-red" },
  hold: { label: "Wait", tone: "tone-gray" },
  note: { label: "Overview", tone: "tone-violet" },
};

const detail = (d: DtAutoDecision["detail"]) =>
  [
    d.sizeUsdt != null && d.price != null
      ? `${usdt(d.sizeUsdt)} at ${formatPx(d.price)}`
      : null,
    d.tp != null ? `TP ${formatPx(d.tp)}` : null,
    d.sl != null ? `SL ${formatPx(d.sl)}` : null,
    d.expectedLow != null ? `expects no lower than ${formatPx(d.expectedLow)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

function OrderLine({ o, last }: { o: DtOrder; last: number | undefined }) {
  const p =
    o.status === "closed"
      ? o.pnlUsdt
      : o.status === "open" && last != null
        ? unrealisedPnl(o, last)
        : null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
      <span className="w-24">
        <CoinName symbol={o.symbol} orderId={o.id} />
      </span>
      <span className="w-20 text-xs text-fg-muted">
        {o.status === "pending"
          ? "Waiting"
          : o.status === "open"
            ? "Holding"
            : (REASON[o.closeReason ?? ""] ?? "Closed")}
      </span>
      <span className="tabular-nums">
        {usdt(o.sizeUsdt)} at {formatPx(o.filledPrice ?? o.price)}
      </span>
      <span className="text-xs tabular-nums text-fg-muted">
        {o.status === "closed"
          ? o.exitPrice != null && `sold at ${formatPx(o.exitPrice)}`
          : `TP ${formatPx(o.tp)}${o.sl != null ? ` · SL ${formatPx(o.sl)}` : ""}`}
      </span>
      <span className="flex-1" />
      <span className={cx("tabular-nums", tone(p))}>
        {o.status === "pending" ? "" : pnl(p)}
      </span>
      {o.error && (
        <span className="w-full text-xs text-danger-text">{o.error}</span>
      )}
    </li>
  );
}

/**
 * Claude: the coins it trades on its own with what is left of each budget, its orders, and every decision with its
 * reason, refused ones too. Coins are switched on in Setup; Stop everything switches them all off.
 */
export function AutoTab({ onSetup }: { onSetup: () => void }) {
  const q = useDtAuto();
  const stop = useDtMutation<void>(() => dtApi.autoStop());
  const [sure, setSure] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const s = q.data;
  const prices = useDtPrices(
    (s?.live ?? []).filter((o) => o.status === "open").map((o) => o.symbol),
  ).data;
  if (q.isLoading) return <Loading />;
  if (q.error || !s)
    return <Alert>Could not load this: {errorMessage(q.error)}</Alert>;
  const sold = s.closed.filter((o) => o.filledAt);
  const nothing = !s.coins.length && !s.live.length && !s.decisions.length;

  return (
    <div className="space-y-4">
      {!s.coins.length && (
        <EmptyState
          icon="sparkles"
          title="Claude trades no coin right now"
          description="Every coin is off until you switch it on: Setup → Claude trades, with a budget for that coin."
          action={<Button onClick={onSetup}>Open Setup</Button>}
        />
      )}
      {s.coins.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <h2 className="flex-1 text-sm font-semibold">
              Trading on its own
            </h2>
            <Button
              size="sm"
              variant="danger"
              disabled={stop.isPending}
              onBlur={() => setSure(false)}
              title="Switches every coin off and cancels Claude's waiting buys. What it holds stays, with its take profit."
              onClick={() =>
                sure
                  ? stop.mutate(undefined, {
                      onSuccess: () => toast("Claude stopped on every coin"),
                      onError: (e) => toast(errorMessage(e), "error"),
                    })
                  : setSure(true)
              }
            >
              {sure ? "Stop all coins? Click again" : "Stop everything"}
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {s.coins.map((c) => (
              <button
                key={c.symbol}
                type="button"
                onClick={() => setEdit(c.symbol)}
                className="card p-3 text-left hover:bg-subtle"
              >
                <span className="flex items-center justify-between">
                  <span className="font-semibold">{coin(c.symbol)}</span>
                  <span
                    className={cx("text-sm tabular-nums", tone(c.realisedUsdt))}
                    title="Closed trades since it was switched on"
                  >
                    {pnl(c.realisedUsdt)}
                  </span>
                </span>
                <span className="mt-1 block text-xs tabular-nums text-fg-muted">
                  {usdt(c.usedUsdt)} in use · {usdt(c.leftUsdt)} left of{" "}
                  {usdt(c.budgetUsdt)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {s.live.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Its orders now</h2>
          <ul className="card divide-y divide-line">
            {s.live.map((o) => (
              <OrderLine key={o.id} o={o} last={prices?.[o.symbol]} />
            ))}
          </ul>
        </section>
      )}

      {!nothing && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">What it decided, and why</h2>
          {!s.decisions.length ? (
            <p className="text-sm text-fg-muted">
              Nothing yet: it looks within a few minutes when studio-hq is
              running on your Mac.
            </p>
          ) : (
            <ul className="card divide-y divide-line">
              {s.decisions.map((d) => (
                <li key={d.id} className="space-y-1 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="text-xs text-fg-subtle">
                      {vnTime(d.at)}
                    </span>
                    {d.symbol && (
                      <span className="font-semibold">{coin(d.symbol)}</span>
                    )}
                    <Chip map={ACTION} k={d.action} />
                    {d.status === "refused" && (
                      <span className="chip tone-amber">Not carried out</span>
                    )}
                    <span className="text-xs tabular-nums text-fg-muted">
                      {detail(d.detail)}
                    </span>
                  </div>
                  <p className="whitespace-pre-line text-[13px] text-fg-secondary">
                    {d.reason}
                  </p>
                  {d.message && (
                    <p className="text-xs text-warning-text">{d.message}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {sold.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Closed trades</h2>
          <ul className="card divide-y divide-line">
            {sold.map((o) => (
              <OrderLine key={o.id} o={o} last={undefined} />
            ))}
          </ul>
        </section>
      )}

      {edit && (
        <AutoDialog
          symbol={edit}
          budget={s.coins.find((c) => c.symbol === edit)?.budgetUsdt ?? null}
          onClose={() => setEdit(null)}
        />
      )}
    </div>
  );
}
