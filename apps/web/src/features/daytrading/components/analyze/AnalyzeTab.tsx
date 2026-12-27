import type { DtAnalysis } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Icon } from "@/shared/ui/icons";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { dtApi, useCursorPager, useDtAnalyses, useDtMutation, vnTime } from "../../api";
import { Pager } from "../Pager";
import { AnalyzeDialog } from "./AnalyzeDialog";
import { headline } from "./headline";

/** One analysis: a line with when and its first words; opened, all of it with its images. */
function AnalysisRow({ a, onEdit }: { a: DtAnalysis; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const remove = useDtMutation(dtApi.analysisRemove);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm hover:bg-subtle sm:gap-3 sm:px-4"
      >
        <Icon name="chevron-right" className={cx("h-4 w-4 shrink-0 text-fg-subtle transition-transform", open && "rotate-90")} />
        <span className="shrink-0 text-xs tabular-nums text-fg-muted">{vnTime(a.createdAt)}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{headline(a)}</span>
        {a.images.length > 0 && (
          <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-fg-muted" title={`${a.images.length} images`}>
            <Icon name="image" className="h-3.5 w-3.5" /> {a.images.length}
          </span>
        )}
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-4 pt-2 sm:pl-11 sm:pr-4">
          {a.text && <p className="whitespace-pre-wrap break-words text-sm leading-6 text-fg-secondary">{a.text}</p>}
          {a.images.length > 0 && (
            <div className={cx("grid gap-2", a.images.length > 1 && "sm:grid-cols-2")}>
              {a.images.map((url, i) => (
                <a key={url} href={url} target="_blank" rel="noreferrer" title="Open the image">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={`Image ${i + 1}`}
                    loading="lazy"
                    className="max-h-[480px] w-full rounded-lg border border-line bg-subtle object-contain"
                  />
                </a>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={onEdit}>
              <Icon name="pen" className="h-3.5 w-3.5" /> Edit
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={remove.isPending}
              onBlur={() => setSure(false)}
              onClick={() => (sure ? remove.mutate(a.id, { onError: (e) => toast(errorMessage(e), "error") }) : setSure(true))}
            >
              {sure ? "Delete it? Click again" : "Delete"}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Analyze: what you wrote about the market, newest first, each a row that opens; the button writes a new one. */
export function AnalyzeTab() {
  const pager = useCursorPager();
  const q = useDtAnalyses(pager.cursor);
  const [dialog, setDialog] = useState<"new" | DtAnalysis | null>(null);
  const items = q.data?.items ?? [];
  const write = (
    <Button variant="primary" onClick={() => setDialog("new")}>
      <Icon name="pen" /> Analyze
    </Button>
  );

  return (
    <div className="space-y-3">
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <Alert>Could not load your analyses: {errorMessage(q.error)}</Alert>
      ) : !items.length && !pager.hasPrev ? (
        <EmptyState icon="pen" title="No analysis yet" description="Write what you see and what you plan, with chart screenshots." action={write} />
      ) : (
        <>
          <div className="flex justify-end">{write}</div>
          <ul className="card divide-y divide-line overflow-hidden">
            {items.map((a) => (
              <AnalysisRow key={a.id} a={a} onEdit={() => setDialog(a)} />
            ))}
          </ul>
        </>
      )}
      <Pager
        page={pager.page}
        hasPrev={pager.hasPrev}
        hasNext={!!q.data?.nextCursor}
        onPrev={pager.prev}
        onNext={() => q.data?.nextCursor && pager.next(q.data.nextCursor)}
        busy={q.isFetching}
      />
      {dialog && <AnalyzeDialog analysis={dialog === "new" ? undefined : dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
