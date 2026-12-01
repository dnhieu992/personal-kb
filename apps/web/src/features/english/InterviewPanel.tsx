'use client';

import type { InterviewReport, InterviewReview } from '@pkb/contracts';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '@/shared/ui/icons';
import { cx } from '@/shared/ui/kit';
import { interviewApi, scoreTone } from './interview';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  error?: boolean;
}

const SCORE_LABELS: [keyof InterviewReport['scores'], string][] = [
  ['accuracy', 'Accuracy'],
  ['depth', 'Depth'],
  ['tradeoffs', 'Trade-offs'],
  ['clarity', 'Clarity'],
];

/**
 * The interviewer, docked on the right third: the technical report card first, then a chat to
 * answer its follow-ups or push back. The chat lives in page memory only (one per review);
 * it never changes the score — fix the article and evaluate again.
 */
export function InterviewPanel({ review, evaluating }: { review: InterviewReview | null; evaluating: boolean }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages([]);
    setDraft('');
  }, [review?.id]);

  useEffect(() => {
    if (messages.length) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const ready = review?.status === 'READY' && !!review.report;

  async function send(text = draft) {
    const question = text.trim();
    if (!question || busy || !ready) return;
    const history = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m, { role: 'user', content: question }]);
    setDraft('');
    setBusy(true);
    try {
      const { answer } = await interviewApi.chat(review!.id, { question, history });
      setMessages((m) => [...m, { role: 'assistant', content: answer }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', content: `Không gửi được: ${(e as Error).message}`, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="flex h-full min-h-[28rem] flex-col overflow-hidden rounded-xl border border-line bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Icon name="briefcase" className="h-4 w-4 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-fg">Interviewer</p>
          <p className="truncate text-xs text-fg-muted">Senior software engineer · chấm theo chuẩn Senior</p>
        </div>
        {messages.length > 0 && (
          <button onClick={() => setMessages([])} disabled={busy} className="btn btn-ghost btn-xs text-fg-subtle" title="Xoá chat">
            <Icon name="refresh" /> Mới
          </button>
        )}
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {!review && !evaluating && (
          <p className="text-sm text-fg-muted">
            Viết xong thì bấm <b>Evaluate</b>. Interviewer sẽ đọc bài, chấm điểm, chỉ ra chỗ đúng/sai, gợi ý kiến thức nên biết và hỏi lại bạn như
            trong buổi phỏng vấn.
          </p>
        )}
        {(evaluating || review?.status === 'PENDING') && (
          <div className="flex items-center gap-2 rounded-xl border border-line bg-subtle px-3 py-3 text-sm text-fg-muted">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emphasis border-t-accent" />
            Interviewer đang đọc bài của bạn… (thường 1–2 phút)
          </div>
        )}
        {review?.status === 'FAILED' && (
          <div className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text">
            Đánh giá thất bại: {review.error ?? 'lỗi không rõ'}. Bấm Evaluate để thử lại.
          </div>
        )}
        {ready && <ReportCard report={review!.report!} />}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="ml-8 flex justify-end">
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
        {busy && <p className="animate-pulse text-sm text-fg-muted">Interviewer đang trả lời…</p>}
        {ready && messages.length === 0 && review!.report!.followUps.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-fg-muted">Trả lời câu hỏi follow-up (bấm để trích vào ô chat):</p>
            {review!.report!.followUps.map((q) => (
              <button
                key={q}
                onClick={() => setDraft(`Q: ${q}\nA: `)}
                className="block w-full rounded-lg border border-line bg-subtle px-3 py-2 text-left text-sm text-fg hover:border-accent/40"
              >
                ❓ {q}
              </button>
            ))}
          </div>
        )}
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
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            disabled={!ready}
            rows={3}
            maxLength={4000}
            placeholder={ready ? 'Trả lời, hỏi lại hoặc phản biện…' : 'Chat mở sau khi có kết quả đánh giá'}
            className="input max-h-48 flex-1 resize-none text-sm"
          />
          <button type="submit" disabled={busy || !ready || !draft.trim()} className="btn btn-primary btn-icon" aria-label="Gửi">
            <Icon name="send" />
          </button>
        </div>
        <p className="hint mt-1">Enter gửi · Shift+Enter xuống dòng · chat không được lưu và không đổi điểm</p>
      </form>
    </aside>
  );
}

function ReportCard({ report }: { report: InterviewReport }) {
  return (
    <div className="space-y-3 rounded-xl border border-line bg-subtle p-3 text-sm">
      <div className="flex items-start gap-3">
        <span className={cx('chip shrink-0 px-2.5 py-1 text-lg font-bold tabular-nums', scoreTone(report.score))}>{report.score}</span>
        <p className="pt-0.5 font-medium text-fg">{report.verdict}</p>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {SCORE_LABELS.map(([k, label]) => (
          <div key={k}>
            <div className="flex justify-between text-xs text-fg-muted">
              <span>{label}</span>
              <span className="tabular-nums">{report.scores[k]}/10</span>
            </div>
            <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-accent" style={{ width: `${report.scores[k] * 10}%` }} />
            </div>
          </div>
        ))}
      </div>
      {report.progress && (
        <p className="rounded-lg bg-accent-soft px-3 py-2 text-[13px] text-accent-text">
          <b>So với lần trước:</b> {report.progress}
        </p>
      )}

      <Block icon="❌" title="Điểm sai" count={report.mistakes.length} open>
        {report.mistakes.map((m, i) => (
          <li key={i} className="space-y-1">
            <p>
              <span className={cx('chip mr-1', m.severity === 'critical' ? 'tone-red' : 'tone-amber')}>{m.severity}</span>
              <q className="italic text-fg-muted">{m.quote}</q>
            </p>
            <p className="text-fg-secondary">{m.problem}</p>
            <p className="rounded-md border border-success/25 bg-success-soft px-2 py-1 text-success-text">✔ {m.correction}</p>
          </li>
        ))}
      </Block>
      <Block icon="⚠️" title="Thiếu sót" count={report.gaps.length} open>
        {report.gaps.map((g, i) => (
          <li key={i}>
            <b className="text-fg">{g.topic}</b> — <span className="text-fg-secondary">{g.why}</span>
          </li>
        ))}
      </Block>
      <Block icon="💡" title="Kiến thức bổ sung" count={report.learn.length} open>
        {report.learn.map((l, i) => (
          <li key={i}>
            <b className="text-fg">{l.concept}</b>
            <p className="text-fg-secondary">{l.explanation}</p>
            <p className="text-fg-muted">→ Áp dụng: {l.apply}</p>
          </li>
        ))}
      </Block>
      <Block icon="✅" title="Điểm đúng" count={report.strengths.length}>
        {report.strengths.map((s, i) => (
          <li key={i}>
            <q className="italic text-fg-muted">{s.quote}</q>
            <p className="text-fg-secondary">{s.point}</p>
          </li>
        ))}
      </Block>
    </div>
  );
}

function Block({ icon, title, count, open, children }: { icon: string; title: string; count: number; open?: boolean; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <details open={open} className="group border-t border-line pt-2">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-fg">
        <span>{icon}</span> {title} <span className="text-xs font-normal text-fg-muted">({count})</span>
        <Icon name="chevron-down" className="ml-auto h-4 w-4 text-fg-subtle transition-transform group-open:rotate-180" />
      </summary>
      <ul className="mt-2 space-y-3 text-[13px]">{children}</ul>
    </details>
  );
}
