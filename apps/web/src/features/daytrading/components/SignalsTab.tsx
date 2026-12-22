import type { DtRun } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { cx } from "@/shared/ui/primitives";
import { type SignalFilter, useCursorPager, useDtSignals } from "../api";
import { Pager } from "./Pager";
import { SignalsTable } from "./SignalsTable";
import { SwingToday } from "./SwingToday";

const FILTERS: [SignalFilter, string, string][] = [
  ["all", "All", "Every setup, newest first"],
  [
    "ordering",
    "Ordering",
    "Setups with a limit buy waiting to fill on the exchange",
  ],
];

/**
 * What the Swing Trader's last scan saw ("Today"), then every signal handed in, newest first, page by page;
 * Ordering = those with a limit buy waiting.
 */
export function SignalsTab({
  run,
  empty,
}: {
  run: DtRun | null;
  empty: React.ReactNode;
}) {
  const pager = useCursorPager();
  const [filter, setFilter] = useState<SignalFilter>("all");
  const q = useDtSignals(filter, pager.cursor);
  const rows = q.data?.items ?? [];
  return (
    <div className="space-y-4">
      <SwingToday run={run} />
      <div
        className="inline-flex rounded-lg border border-line bg-surface p-0.5"
        role="group"
        aria-label="Signals filter"
      >
        {FILTERS.map(([f, label, hint]) => (
          <button
            key={f}
            type="button"
            title={hint}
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
            {label}
          </button>
        ))}
      </div>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <Alert>Could not load signals: {errorMessage(q.error)}</Alert>
      ) : !rows.length && pager.page === 1 ? (
        filter === "all" ? (
          empty
        ) : (
          <EmptyState
            icon="wallet"
            title="No limit buys waiting"
            description="Press Order on a setup to place one; it stays here until it fills, then moves to the order history."
          />
        )
      ) : (
        <SignalsTable signals={rows} />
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
