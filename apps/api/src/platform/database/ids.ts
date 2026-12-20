import { v7 } from 'uuid';

/**
 * All primary keys are UUID v7: time-ordered, so inserts stay index-friendly. `at` (ms) dates the id to when the
 * thing happened, for a row written later (e.g. an order synced in from an exchange) that should sort by that time.
 */
export function newId(at?: number): string {
  return at === undefined ? v7() : v7({ msecs: at });
}
