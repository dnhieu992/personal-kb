import type { DtSignal } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Button, cx } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { coin, dtApi, formatPx, usdt, useDtMutation, vnTime } from "../api";
import { Chip } from "./Chip";
import {
  ChartDialog,
  NoteDialog,
  PlaceOrderDialog,
  RISK,
} from "./SignalDialogs";
import { fromEntry, STAGE, stageDetail, stageOf, VERDICT } from "./SwingPlan";

const day = (iso: string) => vnTime(iso).slice(0, 5);
/** A real limit buy can still be placed: valid, and not over on paper (a held setup may end before its validity). */
const live = (s: DtSignal) =>
  s.outcome === null && Date.parse(s.validTo) > Date.now();

/** Claude's review of a swing setup; the risk level of any other signal. */
function Review({ s }: { s: DtSignal }) {
  const v = s.swing && VERDICT[s.swing.verdict];
  if (!v) return <Chip map={RISK} k={s.risk} />;
  return (
    <span
      className={cx("chip whitespace-nowrap", v.tone)}
      title={`${v.hint}${s.confidence ? ` · confidence ${s.confidence}` : ""}`}
    >
      {v.label}
    </span>
  );
}

/** Where the setup stands on paper (followed by the agent on real prices), not an order. */
function Stage({ s }: { s: DtSignal }) {
  const stage = stageOf(s);
  const detail = stageDetail(s, stage);
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className={cx("chip", STAGE[stage].tone)} title={STAGE[stage].hint}>
        {STAGE[stage].label}
      </span>
      {detail && (
        <span className="text-xs tabular-nums text-fg-muted">{detail}</span>
      )}
    </span>
  );
}

/** The position the rules suggest, % of the trading capital (swing setups only). */
function Size({ s }: { s: DtSignal }) {
  if (!s.swing) return <span className="text-fg-subtle">—</span>;
  return (
    <span
      title={`${s.swing.candidate.sizePct}% of your trading capital: a stop-out then costs ${s.swing.sizing.riskPct}% of it`}
    >
      {s.swing.candidate.sizePct}%
      <span className="block text-2xs text-fg-subtle">of capital</span>
    </span>
  );
}

/** A price with how far it is from the entry under it. */
function Level({ s, to, tone }: { s: DtSignal; to: number; tone: string }) {
  return (
    <>
      <span className={tone}>{formatPx(to)}</span>
      <span className="block text-2xs text-fg-subtle">
        {fromEntry(s.entry, to)}
      </span>
    </>
  );
}

const ENDED: Record<string, string> = {
  cancelled: "Cancelled",
  expired: "Expired unfilled",
  rejected: "Rejected",
};

/** A buy waiting (on the book) or a position held / sold: Order history follows the position from its fill. */
const waiting = (s: DtSignal) => s.order?.status === "pending";
const held = (s: DtSignal) => s.order?.status === "open";

/**
 * The signal's latest order: Ordering (its limit, waiting to fill), Bought (held now, or sold; see Order history), or
 * how an unfilled one ended.
 */
function OrderCell({ s }: { s: DtSignal }) {
  const o = s.order;
  if (!o) return <span className="text-fg-subtle">—</span>;
  if (o.status === "pending")
    return (
      <span
        className="inline-flex items-center gap-1.5 whitespace-nowrap"
        title={`Limit buy at ${formatPx(o.price)} for ${usdt(o.sizeUsdt)}, waiting to fill on the exchange${o.error ? ` · ${o.error}` : ""}`}
      >
        <span className="chip tone-sky">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
          Ordering
        </span>
        <span className="text-xs tabular-nums text-fg-muted">
          @ {formatPx(o.price)}
        </span>
      </span>
    );
  if (o.filled)
    return (
      <span
        className={cx(
          "chip",
          o.status === "open" ? "tone-violet" : "tone-gray",
        )}
        title="See the Order history tab"
      >
        {o.status === "open" ? "Bought · held" : "Bought · sold"}
      </span>
    );
  return (
    <span
      className="whitespace-nowrap text-xs text-fg-subtle"
      title={o.error ?? "The limit buy ended without filling"}
    >
      {ENDED[o.closeReason ?? ""] ?? "Ended"}
    </span>
  );
}

/** Asks before cancelling a waiting limit buy (anything already bought sells at market). */
function CancelOrderDialog({
  s,
  onClose,
}: {
  s: DtSignal;
  onClose: () => void;
}) {
  const close = useDtMutation(dtApi.close);
  const o = s.order!;
  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-3 p-5">
        <h2 className="pr-8 text-base font-semibold">
          Cancel the {coin(s.symbol)} limit buy?
        </h2>
        <p className="text-sm text-fg-muted">
          The limit buy at {formatPx(o.price)} ({usdt(o.sizeUsdt)}) is cancelled
          on the exchange. If part of it has already filled, that part is sold
          at market.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            disabled={close.isPending}
            onClick={() =>
              close.mutate({ id: o.id }, {
                onSuccess: (r) => {
                  toast(
                    r.closeReason === "cancelled"
                      ? "Limit buy cancelled"
                      : `Closed: ${r.pnlUsdt != null ? usdt(r.pnlUsdt) : "done"}`,
                  );
                  onClose();
                },
                onError: (e) => toast(errorMessage(e), "error"),
              })
            }
          >
            Cancel order
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function IconButton({
  icon,
  label,
  onClick,
}: {
  icon: "note" | "chart";
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded p-1.5 text-fg-subtle hover:bg-muted hover:text-fg"
      aria-label={label}
      title={label}
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}

/**
 * Setups (the Swing Trader's, or made by hand): a row each, reading left to right as the plan: Claude's review, buy,
 * stop, target, size, where it stands on paper, your real order. The row's chart button opens the plan step by step.
 */
export function SignalsTable({ signals }: { signals: DtSignal[] }) {
  const [open, setOpen] = useState<{
    kind: "chart" | "note" | "order" | "cancel";
    s: DtSignal;
  } | null>(null);
  const actions = (s: DtSignal) => (
    <span className="inline-flex items-center gap-1">
      <IconButton
        icon="chart"
        label={`Plan and chart of ${coin(s.symbol)}`}
        onClick={() => setOpen({ kind: "chart", s })}
      />
      <IconButton
        icon="note"
        label={`Note for ${coin(s.symbol)}`}
        onClick={() => setOpen({ kind: "note", s })}
      />
      {waiting(s) ? (
        <Button
          size="sm"
          onClick={() => setOpen({ kind: "cancel", s })}
          title="Cancel the limit buy on the exchange"
        >
          Cancel
        </Button>
      ) : (
        <span
          title={
            held(s)
              ? "Bought: follow it in the Order history tab"
              : live(s)
                ? "Place a real limit buy"
                : "This setup has ended"
          }
        >
          <Button
            size="sm"
            disabled={!live(s) || held(s)}
            onClick={() => setOpen({ kind: "order", s })}
          >
            Order
          </Button>
        </span>
      )}
    </span>
  );
  const source = (s: DtSignal) =>
    s.source === "manual" ? (
      <span className="chip tone-gray whitespace-nowrap">Manual</span>
    ) : null;
  const th = "whitespace-nowrap px-4 py-2.5";
  const num = "px-4 py-3 text-right tabular-nums";
  return (
    <>
      {/* Phones: one card per signal, nothing to scroll sideways. */}
      <div className="space-y-2 md:hidden">
        {signals.map((s) => (
          <div key={s.id} className="card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{coin(s.symbol)}</span>
              <span className="text-xs text-fg-subtle">{day(s.validFrom)}</span>
              <Review s={s} />
              {source(s)}
            </div>
            <dl className="mt-2 grid grid-cols-4 gap-2 text-xs">
              <div>
                <dt className="text-fg-subtle">Buy</dt>
                <dd className="font-medium tabular-nums">
                  {formatPx(s.entry)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-subtle">Stop</dt>
                <dd className="tabular-nums">
                  <Level s={s} to={s.sl} tone="text-danger-text" />
                </dd>
              </div>
              <div>
                <dt className="text-fg-subtle">Target</dt>
                <dd className="tabular-nums">
                  <Level s={s} to={s.tp} tone="text-success-text" />
                </dd>
              </div>
              <div>
                <dt className="text-fg-subtle">Size</dt>
                <dd className="tabular-nums">
                  <Size s={s} />
                </dd>
              </div>
            </dl>
            <div className="mt-2">
              <Stage s={s} />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                {s.order && <OrderCell s={s} />}
              </span>
              {actions(s)}
            </div>
          </div>
        ))}
      </div>
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
            <tr>
              <th className={th}>Day</th>
              <th className={th}>Coin</th>
              <th
                className={th}
                title="Claude's review of a swing setup (Take, Caution, Skip); the risk level of a manual one"
              >
                Review
              </th>
              <th className={cx(th, "text-right")}>Limit buy</th>
              <th className={cx(th, "text-right")}>Stop</th>
              <th className={cx(th, "text-right")}>Target</th>
              <th
                className={cx(th, "text-right")}
                title="The position the rules suggest, % of your trading capital"
              >
                Size
              </th>
              <th
                className={th}
                title="Where the setup stands on paper, followed by the agent on real prices"
              >
                On paper
              </th>
              <th className={th} title="Your real order on the exchange">
                Your order
              </th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {signals.map((s) => (
              <tr key={s.id} className="border-b border-line last:border-0">
                <td className="whitespace-nowrap px-4 py-3 text-fg-muted">
                  {day(s.validFrom)}
                </td>
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-2 font-semibold">
                    {coin(s.symbol)} {source(s)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <Review s={s} />
                </td>
                <td className={cx(num, "font-medium")}>{formatPx(s.entry)}</td>
                <td className={num}>
                  <Level s={s} to={s.sl} tone="text-danger-text" />
                </td>
                <td className={num}>
                  <Level s={s} to={s.tp} tone="text-success-text" />
                </td>
                <td className={num}>
                  <Size s={s} />
                </td>
                <td className="px-4 py-3">
                  <Stage s={s} />
                </td>
                <td className="px-4 py-3">
                  <OrderCell s={s} />
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right">
                  {actions(s)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open?.kind === "chart" && (
        <ChartDialog signalId={open.s.id} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "note" && (
        <NoteDialog signal={open.s} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "order" && (
        <PlaceOrderDialog signal={open.s} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "cancel" && open.s.order && (
        <CancelOrderDialog s={open.s} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
