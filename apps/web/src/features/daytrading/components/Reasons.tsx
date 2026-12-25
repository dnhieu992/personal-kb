import type { DtJournalEntry, DtReviewItem } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Button, cx, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { formatPx, useDtNote, vnTime } from "../api";

type Target = { orderId: string; kind: "buy" | "sell" } | { id: string };

/** One thing you did and why: the reason written, or a box to write it. */
function Reason({
  title,
  plan,
  at,
  reason,
  target,
  hint,
}: {
  title: string;
  plan?: string;
  at: string;
  reason: string;
  target: Target;
  hint: string;
}) {
  const save = useDtNote();
  const [edit, setEdit] = useState(!reason);
  const [text, setText] = useState(reason);
  const next = text.trim();
  const submit = () =>
    save.mutate(
      { ...target, reason: next },
      {
        onSuccess: () => setEdit(!next),
        onError: (e) => toast(errorMessage(e), "error"),
      },
    );
  return (
    <li className="space-y-1.5 py-2">
      <p className="flex flex-wrap items-center gap-x-2 text-xs">
        <span className="font-semibold">{title}</span>
        <span className="text-fg-muted">{vnTime(at)}</span>
        {plan && <span className="tabular-nums text-fg-muted">{plan}</span>}
      </p>
      {edit ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Textarea
            rows={2}
            maxLength={2000}
            className="flex-1"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={hint}
            aria-label={`${title}: why`}
          />
          <div className="flex justify-end gap-1.5">
            {reason && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setText(reason);
                  setEdit(false);
                }}
              >
                Cancel
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              disabled={save.isPending || next === reason}
              onClick={submit}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          title="Edit"
          onClick={() => setEdit(true)}
          className="block w-full whitespace-pre-wrap rounded-md text-left text-[13px] hover:bg-muted"
        >
          {reason}
        </button>
      )}
    </li>
  );
}

const level = (name: string, v: number | null | undefined) =>
  v === undefined ? null : `${name} ${v === null ? "none" : formatPx(v)}`;
const moved = (d: DtJournalEntry["detail"]) =>
  (["tp", "sl"] as const)
    .filter((k) => (d.before?.[k] ?? null) !== (d[k] ?? null))
    .map(
      (k) =>
        `${k.toUpperCase()} ${d.before?.[k] == null ? "none" : formatPx(d.before[k])} → ${d[k] == null ? "none" : formatPx(d[k] as number)}`,
    )
    .join(" · ");

/** Why you bought, moved the exits and sold in this position. Claude's own buys are left out: it gives its own reasons. */
export function Reasons({ item }: { item: DtReviewItem }) {
  const { position: p, notes } = item;
  const many = p.buys.length > 1;
  return (
    <ul className={cx("divide-y divide-line border-t border-line")}>
      {p.buys.flatMap((b, i) => {
        const mine = notes.filter((n) => n.orderId === b.orderId);
        const buy = mine.find((n) => n.kind === "buy");
        const sell = mine.find((n) => n.kind === "sell");
        const n = many ? ` ${i + 1}` : "";
        const planned = buy?.detail.tp !== undefined ? buy.detail : b;
        const byHand = b.closeReason === "manual" || b.closeReason === "sold";
        return [
          b.source !== "llm" && (
            <Reason
              key={b.orderId}
              title={`Why buy${n}`}
              at={buy?.at ?? b.at}
              plan={[level("TP", planned.tp), level("SL", planned.sl)]
                .filter(Boolean)
                .join(" · ")}
              reason={buy?.reason ?? ""}
              target={{ orderId: b.orderId, kind: "buy" }}
              hint="Why this coin, this price, this TP and SL? When would you buy lower, or sell early?"
            />
          ),
          ...mine
            .filter((x) => x.kind === "exits")
            .map((x) => (
              <Reason
                key={x.id}
                title={`Why move the exits${n}`}
                at={x.at}
                plan={moved(x.detail)}
                reason={x.reason}
                target={{ id: x.id }}
                hint="What changed your mind?"
              />
            )),
          b.closedAt && byHand && (
            <Reason
              key={`${b.orderId} sell`}
              title={`Why sell${n}`}
              at={b.closedAt}
              reason={sell?.reason ?? ""}
              target={{ orderId: b.orderId, kind: "sell" }}
              hint="Why then, and not at the TP?"
            />
          ),
        ];
      })}
    </ul>
  );
}
