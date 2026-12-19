import { cx } from "@/shared/ui/primitives";

/** A coloured label looked up in a map; a dash when the value is missing or unknown. */
export function Chip({
  map,
  k,
}: {
  map: Record<string, { label: string; tone: string }>;
  k: string | number | null | undefined;
}) {
  const v = k == null ? undefined : map[k];
  if (!v) return <span className="text-fg-subtle">—</span>;
  return (
    <span className={cx("chip whitespace-nowrap", v.tone)}>{v.label}</span>
  );
}
