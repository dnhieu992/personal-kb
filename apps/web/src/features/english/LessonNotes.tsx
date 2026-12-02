'use client';

import type { LessonNoteSection } from '@pkb/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/shared/http';
import { Icon } from '@/shared/ui/icons';
import { cx } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';
import { relativeTime, SECTION_LABEL, useCreateLessonNote, useLessonNotes } from './notes';

/**
 * The Notes button beside "Hỏi Agent" on a lesson, and on /english/review: opens a small panel with
 * a text area. Save (⌘/Ctrl+Enter) files the note against the lesson (if any) and the section open;
 * earlier notes of the same lesson — or, with no lesson, earlier review notes — are listed underneath.
 * All notes: /english/notes.
 */
export function LessonNotesButton({
  lessonId,
  section,
  context,
  className,
}: {
  lessonId?: string;
  section?: LessonNoteSection;
  /** names where the note was written when there is no lesson (e.g. "Kiểm tra từ vựng") */
  context?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const notes = useLessonNotes(lessonId ? { lessonId } : { section }, open);
  const create = useCreateLessonNote();

  useEffect(() => {
    if (!open) return;
    area.current?.focus();
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function save() {
    const content = text.trim();
    if (!content || create.isPending) return;
    create.mutate(
      { lessonId, section, context: lessonId ? undefined : context || 'Ôn tập', content },
      {
        onSuccess: () => {
          setText('');
          toast('Đã lưu note');
        },
        onError: (e) => toast(errorMessage(e), 'error'),
      },
    );
  }

  const count = notes.data?.length ?? 0;

  return (
    <div ref={ref} className={cx('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cx('btn btn-secondary btn-sm', open && 'bg-muted')}
        title="Ghi chú cho bài này"
      >
        <Icon name="note" /> Notes
        {count > 0 && <span className="ml-0.5 text-xs text-fg-subtle">{count}</span>}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(26rem,calc(100vw-2rem))] animate-pop-in rounded-xl border border-line bg-surface p-3 text-left shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-fg">Note</p>
            {section && <span className="chip tone-gray">{SECTION_LABEL[section]}</span>}
          </div>
          <textarea
            ref={area}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // A review test answers on Enter (a window listener): typing a note must not trigger it.
              if (e.key === 'Enter') e.stopPropagation();
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                save();
              }
            }}
            rows={5}
            maxLength={20_000}
            placeholder="Ghi lại điều bạn muốn nhớ…"
            className="input min-h-[7rem] w-full resize-y py-2 text-sm"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <Link href="/english/notes" className="link text-xs">
              Xem tất cả notes
            </Link>
            <div className="flex items-center gap-2">
              <span className="kbd hidden sm:inline">⌘↵</span>
              <button onClick={() => setOpen(false)} className="btn btn-ghost btn-sm">
                Đóng
              </button>
              <button onClick={save} disabled={!text.trim() || create.isPending} className="btn btn-primary btn-sm">
                <Icon name="check" /> Lưu
              </button>
            </div>
          </div>

          {count > 0 && (
            <ul className="scrollbar-thin mt-3 max-h-60 space-y-2 overflow-y-auto border-t border-line pt-3">
              {notes.data!.map((n) => (
                <li key={n.id} className="rounded-lg bg-subtle px-2.5 py-2">
                  <p className="whitespace-pre-wrap break-words text-[13px] text-fg-secondary">{n.content}</p>
                  <p className="mt-1 text-[11px] text-fg-subtle" title={new Date(n.createdAt).toLocaleString('vi-VN')}>
                    {relativeTime(n.createdAt)}
                    {lessonId ? n.section && ` · ${SECTION_LABEL[n.section]}` : ` · ${n.lessonTitle}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
