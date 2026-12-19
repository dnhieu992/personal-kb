import { errorMessage } from "@/shared/http";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { useCursorPager, useDtSignals } from "../api";
import { Pager } from "./Pager";
import { SignalsTable } from "./SignalsTable";

/** Every signal the agent has handed in, newest first, page by page. */
export function SignalsTab({ empty }: { empty: React.ReactNode }) {
  const pager = useCursorPager();
  const q = useDtSignals(pager.cursor);
  if (q.isLoading) return <Loading />;
  if (q.error)
    return <Alert>Could not load signals: {errorMessage(q.error)}</Alert>;
  if (!q.data?.items.length && pager.page === 1) return <>{empty}</>;
  return (
    <div className="space-y-4">
      <SignalsTable signals={q.data?.items ?? []} />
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
