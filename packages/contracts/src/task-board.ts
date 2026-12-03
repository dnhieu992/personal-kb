/**
 * The all-projects Task Management board (/tasks). Positions are per project, so a column
 * that mixes projects is ordered by meaning instead: priority, then due date, then recency.
 */
export interface BoardTask {
  title: string;
  projectId: string;
  priority: number;
  dueDate: string | null;
  updatedAt: string;
  tags: string[];
}

export interface BoardFilter {
  /** any of these projects; empty = all */
  projectIds: string[];
  /** has ALL of these tags; empty = no tag filter */
  tags: string[];
  /** case-insensitive substring of the title */
  q: string;
}

/** Higher priority first; nearest due date first (no due date last); most recently updated first. */
export function compareBoardTasks(a: BoardTask, b: BoardTask): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  return a.updatedAt === b.updatedAt ? 0 : a.updatedAt > b.updatedAt ? -1 : 1;
}

export function matchesBoardFilter(t: BoardTask, f: BoardFilter): boolean {
  if (f.projectIds.length && !f.projectIds.includes(t.projectId)) return false;
  if (f.tags.length && !f.tags.every((tag) => t.tags.includes(tag))) return false;
  const q = f.q.trim().toLowerCase();
  return !q || t.title.toLowerCase().includes(q);
}

export function boardColumn<T extends BoardTask>(tasks: T[], f: BoardFilter): T[] {
  return tasks.filter((t) => matchesBoardFilter(t, f)).sort(compareBoardTasks);
}
