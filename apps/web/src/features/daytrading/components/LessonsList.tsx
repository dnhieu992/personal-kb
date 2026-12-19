import { errorMessage } from "@/shared/http";
import { Loading } from "@/shared/ui/kit";
import { Button } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { dtApi, useDtMutation, useDtProposals } from "../api";

const onError = (e: unknown) => toast(errorMessage(e), "error");

/** Lessons the agent suggests from the graded orders; approved ones go into the notebook it reads before every plan. */
export function LessonsList() {
  const q = useDtProposals();
  const approve = useDtMutation(dtApi.approve);
  const reject = useDtMutation(dtApi.reject);
  const pending = (q.data ?? []).filter((p) => p.status === "pending");
  if (q.isLoading) return <Loading />;
  if (!pending.length)
    return (
      <p className="text-[13px] text-fg-muted">
        Nothing to review. The agent suggests lessons once a week.
      </p>
    );
  return (
    <div className="divide-y divide-line rounded-lg border border-line">
      {pending.map((p) => (
        <div key={p.id} className="space-y-2 px-4 py-3">
          <p className="text-sm">{p.summary}</p>
          {p.evidence && <p className="text-xs text-fg-muted">{p.evidence}</p>}
          <div className="flex gap-2">
            {p.kind === "lesson" && (
              <Button
                size="sm"
                variant="primary"
                disabled={approve.isPending}
                onClick={() =>
                  approve.mutate(p.id, {
                    onSuccess: () => toast("Added to the notebook"),
                    onError,
                  })
                }
              >
                Approve
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={reject.isPending}
              onClick={() => reject.mutate(p.id, { onError })}
            >
              Reject
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
