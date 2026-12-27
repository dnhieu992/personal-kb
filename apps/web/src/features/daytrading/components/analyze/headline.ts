import type { DtAnalysis } from "@pkb/contracts";

/** What a closed row says: the first line written, without a heading's or a list's mark. */
export function headline(a: Pick<DtAnalysis, "text" | "images">): string {
  const line = a.text.split("\n").find((l) => l.trim());
  return line ? line.trim().replace(/^(#{1,6}|[-*•])\s+/, "") : "Images only";
}
