/** Lowercased, trimmed, de-duplicated, order kept. Shared by notes and tasks. */
export function normalizeTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const v = t.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, ' ');
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}
