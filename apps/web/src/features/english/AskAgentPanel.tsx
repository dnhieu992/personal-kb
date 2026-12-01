'use client';

import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, AskLessonBody, AskTurn } from './api';
import { Icon } from '@/shared/ui/icons';
import { cx } from '@/shared/ui/kit';

/** What a question is about: a tab of the lesson, or one exercise. */
export interface AskContext {
  section: NonNullable<AskLessonBody['section']>;
  exerciseIndex?: number;
  userAnswer?: string;
  /** shown on the panel, e.g. "Câu 3 · Trắc nghiệm" */
  label: string;
}

interface Message extends AskTurn {
  label?: string;
  error?: boolean;
}

const SUGGESTIONS: Record<string, string[]> = {
  theory: ['Giải thích lại điểm ngữ pháp này đơn giản hơn', 'Cho thêm 3 ví dụ trong công việc IT', 'Khi nào KHÔNG dùng cấu trúc này?'],
  vocab: ['Phân biệt các từ dễ nhầm trong bài', 'Cách phát âm các từ khó', 'Cho collocation hay đi với các từ này'],
  practice: ['Gợi ý giúp tôi, đừng nói đáp án', 'Vì sao đáp án này đúng?', 'Tôi sai ở đâu?'],
  listening: ['Mẹo nghe hiểu cho bài này', 'Các cụm từ hay gặp khi nghe họp/stand-up'],
};

/**
 * "Hỏi Agent": a tutor chat about the lesson, docked on the right. The chat lives in
 * page memory only (per lesson); each question is one headless Claude call on the server.
 */
export function AskAgentPanel({
  lessonId,
  open,
  context,
  onClose,
}: {
  lessonId: string;
  open: boolean;
  context: AskContext;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // A new lesson starts a new chat.
  useEffect(() => {
    setMessages([]);
    setDraft('');
  }, [lessonId]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, context.label]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  async function send(text = draft) {
    const question = text.trim();
    if (!question || busy) return;
    const history: AskTurn[] = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m, { role: 'user', content: question, label: context.label }]);
    setDraft('');
    setBusy(true);
    try {
      const { answer } = await api.course.ask(lessonId, {
        question,
        history,
        section: context.section,
        exerciseIndex: context.exerciseIndex,
        userAnswer: context.userAnswer || undefined,
      });
      setMessages((m) => [...m, { role: 'assistant', content: answer }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', content: `Không hỏi được: ${(e as Error).message}`, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside
      aria-hidden={!open}
      // Keys typed here must not reach the exercise shortcuts (Enter = check, 1–4 = pick).
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
      className={cx(
        'fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-line bg-surface shadow-2xl transition-transform duration-200 sm:w-[26rem]',
        open ? 'translate-x-0' : 'pointer-events-none translate-x-full',
      )}
    >
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Icon name="sparkles" className="h-4 w-4 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-fg">Hỏi Agent</p>
          <p className="truncate text-xs text-fg-muted">Đang hỏi về: {context.label}</p>
        </div>
        {messages.length > 0 && (
          <button
            onClick={() => setMessages([])}
            disabled={busy}
            className="btn btn-ghost btn-xs text-fg-subtle"
            title="Bắt đầu cuộc hỏi mới"
          >
            <Icon name="refresh" /> Mới
          </button>
        )}
        <button onClick={onClose} className="btn btn-ghost btn-icon btn-sm text-fg-muted" aria-label="Đóng">
          <Icon name="x" />
        </button>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-sm text-fg-muted">
              Hỏi bất cứ điều gì chưa rõ trong bài — ngữ pháp, từ vựng, vì sao đáp án đúng/sai. Agent đã đọc nội dung bài
              {context.exerciseIndex !== undefined ? ' và câu bạn đang làm' : ''}.
            </p>
            <div className="flex flex-col items-start gap-2">
              {(SUGGESTIONS[context.section] ?? []).map((s) => (
                <button key={s} onClick={() => send(s)} className="chip tone-violet text-left hover:opacity-80">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="ml-8 flex flex-col items-end">
              {m.label && <span className="mb-1 text-[11px] text-fg-subtle">{m.label}</span>}
              <p className="whitespace-pre-wrap rounded-2xl rounded-br-sm bg-accent-soft px-3 py-2 text-sm text-fg">{m.content}</p>
            </div>
          ) : (
            <div
              key={i}
              className={cx(
                'prose-kb mr-4 rounded-2xl rounded-bl-sm border px-3 py-2 text-[13.5px]',
                m.error ? 'border-danger/30 bg-danger-soft text-danger-text' : 'border-line bg-subtle',
              )}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
            </div>
          ),
        )}
        {busy && <p className="animate-pulse text-sm text-fg-muted">Agent đang trả lời…</p>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="border-t border-line p-3"
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            rows={2}
            maxLength={2000}
            placeholder="Bạn chưa rõ điều gì?"
            className="input max-h-40 flex-1 resize-none text-sm"
          />
          <button type="submit" disabled={busy || !draft.trim()} className="btn btn-primary btn-icon" aria-label="Gửi">
            <Icon name="send" />
          </button>
        </div>
        <p className="hint mt-1">Enter để gửi · Shift+Enter xuống dòng · Esc đóng</p>
      </form>
    </aside>
  );
}

/** The "Hỏi Agent" trigger used in the lesson header and on each exercise. */
export function AskAgentButton({ onClick, className, small }: { onClick: () => void; className?: string; small?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx('btn btn-secondary', small ? 'btn-xs' : 'btn-sm', className)}
      title="Hỏi Agent về phần chưa rõ"
    >
      <Icon name="sparkles" /> Hỏi Agent
    </button>
  );
}
