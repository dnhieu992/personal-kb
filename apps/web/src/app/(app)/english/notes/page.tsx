'use client';

import type { LessonNote } from '@pkb/contracts';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { dayLabel, SECTION_LABEL, useDeleteLessonNote, useLessonNotes, useUpdateLessonNote } from '@/features/english/notes';
import { errorMessage } from '@/shared/http';
import { Icon } from '@/shared/ui/icons';
import { Alert, cx, EmptyState, Loading, PageHeader } from '@/shared/ui/kit';
import { toast } from '@/shared/ui/toast';

/** Every note written on a lesson, newest first, grouped by day like an activity log. */
export default function EnglishNotesPage() {
  const q = useLessonNotes();
  const [filter, setFilter] = useState('');

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = (q.data ?? []).filter(
      (n) => !f || n.content.toLowerCase().includes(f) || n.lessonTitle.toLowerCase().includes(f),
    );
    const out: { day: string; notes: LessonNote[] }[] = [];
    for (const n of list) {
      const day = dayLabel(n.createdAt);
      if (out.at(-1)?.day === day) out.at(-1)!.notes.push(n);
      else out.push({ day, notes: [n] });
    }
    return out;
  }, [q.data, filter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notes"
        description="Những ghi chú bạn tự viết trong lúc học và ôn tập, mới nhất ở trên. Thêm note bằng nút Notes ở mỗi bài học và ở trang Ôn tập."
      />

      {q.isPending && <Loading />}
      {q.error && <Alert title="Không tải được notes.">{errorMessage(q.error)}</Alert>}
      {q.data?.length === 0 && (
        <EmptyState
          icon="note"
          title="Chưa có note nào"
          description="Mở một bài học và bấm Notes (cạnh nút Hỏi Agent) để ghi lại điều bạn muốn nhớ."
          action={
            <Link href="/english" className="btn btn-primary">
              <Icon name="graduation" /> Tới khoá học
            </Link>
          }
        />
      )}

      {!!q.data?.length && (
        <>
          <div className="flex items-center gap-3">
            <label className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-fg-subtle focus-within:border-accent sm:max-w-sm">
              <Icon name="search" className="h-4 w-4 shrink-0" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Lọc theo nội dung hoặc tên bài…"
                className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-subtle"
              />
            </label>
            <span className="text-[13px] text-fg-muted">{q.data.length} notes</span>
          </div>

          {groups.length === 0 && <p className="text-sm text-fg-muted">Không có note nào khớp “{filter}”.</p>}

          <div className="space-y-8">
            {groups.map((g) => (
              <section key={g.day}>
                <h2 className="eyebrow mb-3">{g.day}</h2>
                <ol className="relative">
                  {g.notes.map((n, i) => (
                    <NoteEntry key={n.id} note={n} last={i === g.notes.length - 1} />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function NoteEntry({ note, last }: { note: LessonNote; last: boolean }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.content);
  const update = useUpdateLessonNote();
  const remove = useDeleteLessonNote();
  const created = new Date(note.createdAt);
  const edited = new Date(note.updatedAt).getTime() - created.getTime() > 1000;

  function save() {
    const content = text.trim();
    if (!content) return;
    update.mutate(
      { id: note.id, content },
      { onSuccess: () => setEditing(false), onError: (e) => toast(errorMessage(e), 'error') },
    );
  }

  return (
    <li className="group relative flex gap-3 pb-5">
      {/* timeline rail */}
      {!last && <span className="absolute left-[15px] top-8 bottom-0 w-px bg-line" aria-hidden />}
      <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-fg-muted">
        <Icon name="note" className="h-4 w-4" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 pt-1.5 text-[13.5px]">
          <span className="font-medium text-fg">Bạn</span>
          <span className="text-fg-muted">đã thêm note vào</span>
          {note.lessonId ? (
            <Link href={`/english/lesson/${note.lessonId}`} className="font-medium text-fg hover:text-accent-text hover:underline">
              {note.lessonTitle}
            </Link>
          ) : note.section === 'review' ? (
            <Link href="/english/review" className="font-medium text-fg hover:text-accent-text hover:underline">
              {note.lessonTitle}
            </Link>
          ) : (
            <span className="font-medium text-fg-muted line-through" title="Bài học đã bị xoá">
              {note.lessonTitle}
            </span>
          )}
          {note.level && <span className="chip tone-sky">{note.level}</span>}
          {note.section && (
            <span className={cx('chip', note.section === 'review' ? 'tone-amber' : 'tone-gray')}>{SECTION_LABEL[note.section]}</span>
          )}
          <span className="ml-auto flex items-center gap-1 text-xs text-fg-subtle">
            <time dateTime={note.createdAt} title={created.toLocaleString('vi-VN')}>
              {created.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
            </time>
            {edited && <span title={`Sửa lúc ${new Date(note.updatedAt).toLocaleString('vi-VN')}`}>· đã sửa</span>}
          </span>
        </div>

        {editing ? (
          <div className="mt-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  save();
                }
                if (e.key === 'Escape') setEditing(false);
              }}
              rows={4}
              autoFocus
              className="input w-full resize-y py-2 text-sm"
            />
            <div className="mt-2 flex justify-end gap-2">
              <button
                onClick={() => {
                  setText(note.content);
                  setEditing(false);
                }}
                className="btn btn-ghost btn-sm"
              >
                Huỷ
              </button>
              <button onClick={save} disabled={!text.trim() || update.isPending} className="btn btn-primary btn-sm">
                Lưu
              </button>
            </div>
          </div>
        ) : (
          <div className="relative mt-2 rounded-lg border border-line bg-surface px-3.5 py-2.5">
            <p className="whitespace-pre-wrap break-words text-sm text-fg-secondary">{note.content}</p>
            <div
              className={cx(
                'absolute right-1.5 top-1.5 flex gap-0.5 rounded-md bg-surface opacity-0 transition-opacity',
                'focus-within:opacity-100 group-hover:opacity-100',
              )}
            >
              <button onClick={() => setEditing(true)} className="btn btn-ghost btn-icon btn-xs text-fg-muted" title="Sửa" aria-label="Sửa note">
                <Icon name="pen" />
              </button>
              <button
                onClick={() => {
                  if (!window.confirm('Xoá note này?')) return;
                  remove.mutate(note.id, { onError: (e) => toast(errorMessage(e), 'error') });
                }}
                className="btn btn-ghost btn-icon btn-xs text-fg-muted hover:text-danger-text"
                title="Xoá"
                aria-label="Xoá note"
              >
                <Icon name="trash" />
              </button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
