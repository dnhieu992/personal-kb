'use client';

import type { TaskSummary } from '@pkb/contracts';
import { cx, ProjectDot, Tag } from '@/shared/ui/primitives';

const MAX_TAGS = 3;

/**
 * Card footer: the task's project as a chip (hidden on a single-project board) and up to
 * three tags, the rest folded into "+N" (hover for the full list). Wraps instead of truncating.
 * With handlers, clicking a chip filters the board by it.
 */
export function TaskChips({
  task,
  showProject,
  onProject,
  onTag,
  activeTags = [],
  activeProject = false,
  className,
}: {
  task: TaskSummary;
  showProject?: boolean;
  onProject?: (projectId: string) => void;
  onTag?: (tag: string) => void;
  activeTags?: string[];
  activeProject?: boolean;
  className?: string;
}) {
  if (!showProject && !task.tags.length) return null;
  const shown = task.tags.slice(0, MAX_TAGS);
  const rest = task.tags.slice(MAX_TAGS);
  return (
    <div className={cx('flex flex-wrap items-center gap-1.5', className)}>
      {showProject && (
        <button
          type="button"
          onClick={
            onProject &&
            ((e) => {
              e.stopPropagation();
              onProject(task.projectId);
            })
          }
          title={onProject ? `Filter by ${task.projectName}` : task.projectName}
          className={cx(
            'flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs',
            activeProject ? 'border-accent bg-accent-soft text-accent-text' : 'border-line bg-surface text-fg-secondary',
            onProject ? 'cursor-pointer hover:border-line-strong hover:text-fg' : 'cursor-default',
          )}
        >
          <ProjectDot color={task.projectColor} />
          <span className="truncate">{task.projectName}</span>
        </button>
      )}
      {shown.map((t) => (
        <Tag key={t} name={t} active={activeTags.includes(t)} onClick={onTag && (() => onTag(t))} />
      ))}
      {rest.length > 0 && (
        <span title={rest.map((t) => `#${t}`).join(' ')} className="cursor-default rounded-full bg-muted px-2 py-0.5 text-xs text-fg-muted">
          +{rest.length}
        </span>
      )}
    </div>
  );
}
