import type { Page } from '@pkb/contracts';

/** Fetches one row more than asked to know whether another page follows; the last row's id is the next cursor. */
export function page<E extends { id: string }, T>(rows: E[], limit: number, map: (e: E) => T): Page<T> {
  const more = rows.length > limit;
  const items = rows.slice(0, limit);
  return { items: items.map(map), nextCursor: more ? items[items.length - 1].id : null };
}
