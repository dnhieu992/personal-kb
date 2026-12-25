import {
  DT_RATINGS,
  DT_REVIEW_FILTERS,
  type DtRating,
  type DtReviewFilter,
  type DtReviewItem,
} from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx, Select, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  ago,
  coin,
  dtApi,
  formatPx,
  useCursorPager,
  useDtMutation,
  useDtPrices,
  useDtReview,
  useDtReviews,
  usdt,
  vnTime,
} from "../api";
import { CoinName } from "./chart/CoinName";
import { Chip } from "./Chip";
import { hours } from "./order-format";
import { Pager } from "./Pager";
import { heldHours, PnlCell, STATUS, Timeline } from "./PositionsTable";
import { Reasons } from "./Reasons";
import { Skips } from "./Skips";

const RATING: Record<DtRating, { label: string; on: string }> = {
  good: { label: "Good", on: "tone-green" },
  medium: { label: "Medium", on: "tone-amber" },
  bad: { label: "Bad", on: "tone-red" },
};
const FILTER: Record<DtReviewFilter, string> = {
  noreason: "No reason yet",
  unreviewed: "To rate",
  all: "All",
  good: "Good",
  medium: "Medium",
  bad: "Bad",
};

/** One position: its buys and sales, why you made them, then your rating and comment. Nothing is saved until Save. */
function ReviewCard({
  item,
  last,
}: {
  item: DtReviewItem;
  last: number | undefined;
}) {
  const { position: p, review } = item;
  const save = useDtReview();
  const [rating, setRating] = useState<DtRating | null>(review?.rating ?? null);
  const [comment, setComment] = useState(review?.comment ?? "");
  const [open, setOpen] = useState(p.buys.length <= 3);
  const dirty =
    rating !== (review?.rating ?? null) ||
    comment.trim() !== (review?.comment ?? "");
  // rated before a later DCA buy: saving again, even unchanged, says you have seen it
  const canSave = !!rating && (dirty || item.stale) && !save.isPending;
  const submit = () =>
    rating &&
    save.mutate(
      { key: item.key, rating, comment: comment.trim() },
      { onError: (e) => toast(errorMessage(e), "error") },
    );

  return (
    <article
      className="card grid gap-4 p-4 md:grid-cols-[1fr_20rem]"
      aria-label={`${coin(p.symbol)}, first buy ${vnTime(p.firstBuyAt)}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <CoinName symbol={p.symbol} />
          <Chip map={STATUS} k={p.status} />
          {item.past && (
            <span
              className="chip tone-gray"
              title="Rebuilt from orders older than what this app follows; fees estimated at 0.1% a side"
            >
              Old order
            </span>
          )}
          {item.stale && (
            <span
              className="chip tone-amber"
              title="You bought more after rating it"
            >
              Bought more since
            </span>
          )}
          <span className="flex-1" />
          <span className="text-sm tabular-nums">
            <PnlCell p={p} last={last} />
          </span>
        </div>
        <p className="mt-1 text-xs tabular-nums text-fg-muted">
          {vnTime(p.firstBuyAt)} · {p.buys.length}{" "}
          {p.buys.length === 1 ? "buy" : "buys"} · {usdt(p.boughtUsdt)} in · avg{" "}
          {formatPx(p.avgPrice)} · held {hours(heldHours(p))}
        </p>
        {open ? (
          <div className="mt-2 border-t border-line pt-1">
            <Timeline p={p} />
          </div>
        ) : (
          <button
            type="button"
            className="mt-2 text-xs text-accent-text hover:underline"
            onClick={() => setOpen(true)}
          >
            Show the {p.buys.length} buys
          </button>
        )}
        <Reasons item={item} />
      </div>

      <div className="space-y-2">
        <div className="flex gap-1.5" role="group" aria-label="Your rating">
          {DT_RATINGS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={rating === r}
              onClick={() => setRating(r)}
              className={cx(
                "flex-1 rounded-lg border px-3 py-1.5 text-[13px]",
                rating === r
                  ? cx("border-transparent font-semibold", RATING[r].on)
                  : "border-line text-fg-muted hover:bg-muted hover:text-fg",
              )}
            >
              {RATING[r].label}
            </button>
          ))}
        </div>
        <Textarea
          rows={3}
          maxLength={2000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="What was right or wrong about this decision? e.g. buy 2 was too early"
          aria-label="Comment"
        />
        <div className="flex items-center gap-2">
          <span className="flex-1 text-xs text-fg-subtle">
            {!rating && comment.trim()
              ? "Pick a rating to save"
              : review && !dirty
                ? `Saved ${ago(review.updatedAt)}`
                : ""}
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={!canSave}
            onClick={submit}
          >
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </article>
  );
}

/**
 * Journal: every position (a coin's first buy and its DCA buys), held or closed, with why you bought, moved the exits
 * and sold, and your rating Good / Medium / Bad with a comment; and the coins you passed on. Claude learns how you
 * trade from it. Older orders are read from the exchange when you ask.
 */
export function JournalTab() {
  const pager = useCursorPager();
  const [filter, setFilter] = useState<DtReviewFilter>("noreason");
  const [symbol, setSymbol] = useState("");
  const q = useDtReviews(filter, symbol || undefined, pager.cursor);
  const items = q.data?.items ?? [];
  const prices = useDtPrices(
    items
      .filter((x) => x.position.status === "open")
      .map((x) => x.position.symbol),
  );
  const load = useDtMutation<
    void,
    Awaited<ReturnType<typeof dtApi.importPast>>
  >(() => dtApi.importPast());
  const got = load.data;

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-fg-muted">
        Claude learns to trade like you from this: what you saw, why that price,
        that TP, when you would buy lower or get out. Rate the decision, not the
        result: a losing trade can still be Good.
      </p>
      <Skips />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {DT_REVIEW_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => {
                pager.reset();
                setFilter(f);
              }}
              className={cx(
                "rounded-md px-3 py-1 text-[13px]",
                filter === f
                  ? "bg-accent-soft font-medium text-accent-text"
                  : "text-fg-muted hover:text-fg",
              )}
            >
              {FILTER[f]}
              {q.data &&
                (f === "unreviewed"
                  ? ` (${q.data.counts.unreviewed})`
                  : f === "noreason"
                    ? ` (${q.data.counts.noReason})`
                    : "")}
            </button>
          ))}
        </div>
        <Select
          className="w-32"
          aria-label="Coin"
          value={symbol}
          onChange={(e) => {
            pager.reset();
            setSymbol(e.target.value);
          }}
        >
          <option value="">All coins</option>
          {(q.data?.symbols ?? []).map((s) => (
            <option key={s} value={s}>
              {coin(s)}
            </option>
          ))}
        </Select>
        <span className="hidden flex-1 sm:block" />
        <Button
          size="sm"
          disabled={load.isPending}
          title="Reads your filled orders on the exchange from before this app followed them, up to a year back. It places nothing."
          onClick={() => load.mutate()}
        >
          {load.isPending ? "Reading the exchange…" : "Load older orders"}
        </Button>
      </div>

      {load.error ? (
        <Alert>{errorMessage(load.error)}</Alert>
      ) : (
        got && (
          <p className="text-xs text-fg-muted" role="status">
            {got.added} older orders added, {got.total} kept
            {got.oldest ? `, the first from ${got.oldest.slice(0, 10)}` : ""}.
            Read back to {got.readBackTo.slice(0, 10)}
            {got.stopped ? `. ${got.stopped}` : ""}.
          </p>
        )
      )}

      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <Alert>Could not load the journal: {errorMessage(q.error)}</Alert>
      ) : !items.length ? (
        <EmptyState
          icon="check"
          title={
            q.data?.counts.total
              ? filter === "noreason"
                ? "Every buy has its reason"
                : filter === "unreviewed"
                  ? "Nothing left to rate"
                  : "No positions here"
              : "No positions yet"
          }
          description={
            q.data?.counts.total
              ? undefined
              : "Load older orders to note the trades you made before this app followed them."
          }
        />
      ) : (
        items.map((x) => (
          <ReviewCard
            key={x.key}
            item={x}
            last={prices.data?.[x.position.symbol]}
          />
        ))
      )}
      <Pager
        page={pager.page}
        hasPrev={pager.hasPrev}
        hasNext={!!q.data?.nextCursor}
        onPrev={pager.prev}
        onNext={() => q.data?.nextCursor && pager.next(q.data.nextCursor)}
        busy={q.isFetching}
      />
    </div>
  );
}
