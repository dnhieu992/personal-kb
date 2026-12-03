'use client';

import { matchesBoardFilter, type BoardFilter } from '@pkb/contracts';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useProjects } from '@/features/projects/api';
import { Kanban } from '@/features/tasks/components/Kanban';
import { NewTaskForm } from '@/features/tasks/components/NewTaskForm';
import { useAllTasksBoard } from '@/features/tasks/queries';
import { Button, cx, Empty, Input, ProjectDot, Spinner, Tag } from '@/shared/ui/primitives';

/** Task Management: one kanban board over every task of every active project. */
export default function TasksPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <TaskManagement />
    </Suspense>
  );
}

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

/** Filters live in the URL (?project=a,b&tag=x,y&q=…&old=1) so a reload or bookmark keeps them. */
function useBoardParams() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const filter: BoardFilter = {
    projectIds: list(params.get('project')),
    tags: list(params.get('tag')),
    q: params.get('q') ?? '',
  };
  const includeOldDone = params.get('old') === '1';
  function set(patch: Record<string, string | null>) {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }
  return { filter, includeOldDone, set };
}

const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

function TaskManagement() {
  const { filter, includeOldDone, set } = useBoardParams();
  const board = useAllTasksBoard(includeOldDone);
  const projects = useProjects();
  const tasks = board.data ?? [];

  // Title search: typed locally, written to the URL after a pause.
  const [q, setQ] = useState(filter.q);
  const urlQ = useRef(filter.q);
  useEffect(() => {
    if (q === urlQ.current) return;
    const id = setTimeout(() => {
      urlQ.current = q;
      set({ q: q.trim() || null });
    }, 250);
    return () => clearTimeout(id);
  });

  const live: BoardFilter = { ...filter, q };
  const visible = tasks.filter((t) => matchesBoardFilter(t, live));
  const allTags = useMemo(() => [...new Set(tasks.flatMap((t) => t.tags))].sort(), [tasks]);
  const filtering = filter.projectIds.length > 0 || filter.tags.length > 0 || q.trim() !== '';

  const setProjects = (ids: string[]) => set({ project: ids.join(',') || null });
  const setTags = (tags: string[]) => set({ tag: tags.join(',') || null });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-xl font-semibold sm:text-2xl">Task Management</h1>
        <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-fg-muted">
          <input
            type="checkbox"
            checked={includeOldDone}
            onChange={(e) => set({ old: e.target.checked ? '1' : null })}
            className="accent-[rgb(var(--accent))]"
          />
          Show older done
        </label>
      </header>

      <section className="space-y-2.5 rounded-lg border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search task titles…" className="max-w-xs" />
          {filtering && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQ('');
                urlQ.current = '';
                set({ project: null, tag: null, q: null });
              }}
            >
              Clear filters
            </Button>
          )}
          <span className="ml-auto text-xs tabular-nums text-fg-muted">
            {visible.length} / {tasks.length} tasks
          </span>
        </div>
        <FilterRow label="Projects">
          {projects.data?.map((p) => {
            const on = filter.projectIds.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setProjects(toggle(filter.projectIds, p.id))}
                className={cx(
                  'flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs',
                  on ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-fg-secondary hover:border-line-strong hover:text-fg',
                )}
              >
                <ProjectDot color={p.color} /> {p.name}
              </button>
            );
          })}
        </FilterRow>
        {allTags.length > 0 && (
          <FilterRow label="Tags">
            {allTags.map((t) => (
              <Tag key={t} name={t} active={filter.tags.includes(t)} onClick={() => setTags(toggle(filter.tags, t))} />
            ))}
          </FilterRow>
        )}
      </section>

      <NewTaskForm key={filter.projectIds.length === 1 ? filter.projectIds[0] : 'any'} defaultProjectId={filter.projectIds.length === 1 ? filter.projectIds[0] : undefined} />

      {board.isLoading ? (
        <Spinner />
      ) : !tasks.length ? (
        <Empty>No tasks yet. Add one above.</Empty>
      ) : (
        <>
          {filtering && !visible.length && <Empty>No task matches these filters.</Empty>}
          <Kanban
            projectId={null}
            tasks={visible}
            includeOldDone={includeOldDone}
            onProjectChip={(id) => !filter.projectIds.includes(id) && setProjects([...filter.projectIds, id])}
            onTagChip={(t) => !filter.tags.includes(t) && setTags([...filter.tags, t])}
            activeTags={filter.tags}
            activeProjectIds={filter.projectIds}
          />
        </>
      )}
    </div>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-16 shrink-0 text-xs font-medium uppercase tracking-wide text-fg-muted">{label}</span>
      {children}
    </div>
  );
}
