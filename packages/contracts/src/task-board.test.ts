import { describe, expect, it } from 'vitest';
import { boardColumn, compareBoardTasks, matchesBoardFilter, type BoardTask } from './task-board';

const t = (o: Partial<BoardTask> & { title: string }): BoardTask => ({
  projectId: 'p1',
  priority: 1,
  dueDate: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  tags: [],
  ...o,
});
const none = { projectIds: [], tags: [], q: '' };

describe('compareBoardTasks', () => {
  it('orders by priority desc, then due date asc (none last), then updatedAt desc', () => {
    const xs = [
      t({ title: 'low', priority: 0, dueDate: '2026-12-01' }),
      t({ title: 'no-due', priority: 2 }),
      t({ title: 'due-late', priority: 2, dueDate: '2026-12-20' }),
      t({ title: 'due-soon', priority: 2, dueDate: '2026-12-05' }),
      t({ title: 'urgent', priority: 3 }),
      t({ title: 'no-due-newer', priority: 2, updatedAt: '2026-12-02T00:00:00.000Z' }),
    ];
    expect(xs.sort(compareBoardTasks).map((x) => x.title)).toEqual(['urgent', 'due-soon', 'due-late', 'no-due-newer', 'no-due', 'low']);
  });
});

describe('matchesBoardFilter', () => {
  it('matches everything with an empty filter', () => {
    expect(matchesBoardFilter(t({ title: 'x' }), none)).toBe(true);
  });
  it('projects are OR, tags are AND, q is a case-insensitive title match', () => {
    const x = t({ title: 'Fix Login redirect', projectId: 'p2', tags: ['auth', 'nextjs'] });
    expect(matchesBoardFilter(x, { ...none, projectIds: ['p1', 'p2'] })).toBe(true);
    expect(matchesBoardFilter(x, { ...none, projectIds: ['p1'] })).toBe(false);
    expect(matchesBoardFilter(x, { ...none, tags: ['auth', 'nextjs'] })).toBe(true);
    expect(matchesBoardFilter(x, { ...none, tags: ['auth', 'db'] })).toBe(false);
    expect(matchesBoardFilter(x, { ...none, q: 'login' })).toBe(true);
    expect(matchesBoardFilter(x, { ...none, q: 'logout' })).toBe(false);
  });
});

describe('boardColumn', () => {
  it('filters then sorts', () => {
    const xs = [t({ title: 'a', priority: 0, tags: ['x'] }), t({ title: 'b', priority: 3 }), t({ title: 'c', priority: 2, tags: ['x'] })];
    expect(boardColumn(xs, { ...none, tags: ['x'] }).map((x) => x.title)).toEqual(['c', 'a']);
  });
});
