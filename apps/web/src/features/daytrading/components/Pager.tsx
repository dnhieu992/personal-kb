import { Button } from "@/shared/ui/primitives";

/** Previous / next under a keyset-paged list. */
export function Pager({
  page,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  busy,
}: {
  page: number;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  busy?: boolean;
}) {
  if (!hasPrev && !hasNext) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-[13px] text-fg-muted">
      <span>Page {page}</span>
      <Button size="sm" onClick={onPrev} disabled={!hasPrev || busy}>
        ← Previous
      </Button>
      <Button size="sm" onClick={onNext} disabled={!hasNext || busy}>
        Next →
      </Button>
    </div>
  );
}
