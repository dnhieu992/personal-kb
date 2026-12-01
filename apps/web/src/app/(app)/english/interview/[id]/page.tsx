'use client';

import type { InterviewReview } from '@pkb/contracts';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  interviewApi,
  scoreTone,
  useDeleteInterviewTopic,
  useEvaluateInterview,
  useInterviewTopic,
  useUpdateInterviewTopic,
} from '@/features/english/interview';
import { InterviewEnglishView } from '@/features/english/InterviewEnglish';
import { InterviewPanel } from '@/features/english/InterviewPanel';
import { Markdown } from '@/shared/markdown/Markdown';
import { Dialog } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icons';
import { Alert, cx, Loading } from '@/shared/ui/kit';
import { toast } from '@/shared/ui/toast';

const AUTOSAVE_MS = 1200;

export default function InterviewTopicPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const q = useInterviewTopic(id);
  const update = useUpdateInterviewTopic(id);
  const evaluate = useEvaluateInterview(id);
  const remove = useDeleteInterviewTopic();

  const [content, setContent] = useState<string | null>(null);
  const [tab, setTab] = useState<'write' | 'english'>('write');
  const [preview, setPreview] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const saved = useRef<string | null>(null);
  const latestContent = useRef<string | null>(null);
  latestContent.current = content;

  // Seed the editor once per topic; after that the editor owns the text.
  useEffect(() => {
    if (q.data && content === null) {
      setContent(q.data.content);
      saved.current = q.data.content;
    }
  }, [q.data, content]);

  // Debounced autosave.
  useEffect(() => {
    if (content === null || content === saved.current) return;
    const t = setTimeout(() => {
      saved.current = content;
      update.mutate({ content }, { onError: () => (saved.current = null) });
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content]);

  // Leaving the page with unsaved text: flush it.
  useEffect(
    () => () => {
      const c = latestContent.current;
      if (c !== null && c !== saved.current) void interviewApi.update(id, { content: c }).catch(() => {});
    },
    [id],
  );

  if (q.isPending) return <Loading />;
  if (q.error || !q.data) return <Alert title="Không tải được bài viết.">{(q.error as Error)?.message}</Alert>;

  const topic = q.data;
  const reviews = topic.reviews;
  const latest = reviews.at(-1) ?? null;
  const running = latest?.status === 'PENDING' || evaluate.isPending;
  const shown: InterviewReview | null = reviews.find((r) => r.id === selected) ?? latest;
  const scored = reviews.filter((r) => r.status === 'READY');
  const text = content ?? '';
  const englishCount = shown?.english?.changes.length ?? 0;

  function runEvaluate() {
    if (!text.trim() || running) return;
    saved.current = text;
    setSelected(null);
    evaluate.mutate(text, { onError: (e) => toast((e as Error).message, 'error') });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="min-w-0 space-y-4 lg:col-span-2">
        <Link href="/english/interview" className="inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
          <Icon name="chevron-left" className="h-3.5 w-3.5" /> Interview Check
        </Link>

        <div className="flex flex-wrap items-start gap-3">
          <TitleField
            key={topic.title ?? ''}
            value={topic.title}
            placeholder={topic.reviews.length ? 'Untitled' : 'Tiêu đề sẽ được đặt sau lần Evaluate đầu tiên'}
            onSave={(title) => update.mutate({ title })}
          />
          {scored.length > 0 && (
            <div className="flex items-center gap-1 text-sm" aria-label="Điểm qua các lần đánh giá">
              {scored.map((r, i) => (
                <span key={r.id} className="flex items-center gap-1">
                  {i > 0 && <span className="text-fg-subtle">→</span>}
                  <button
                    onClick={() => setSelected(r.id)}
                    title={new Date(r.createdAt).toLocaleString('vi-VN')}
                    className={cx(
                      'chip px-2 py-0.5 font-semibold tabular-nums',
                      scoreTone(r.score),
                      shown?.id === r.id && 'ring-2 ring-accent/50',
                    )}
                  >
                    {r.score}
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
        {topic.tags.length > 0 && (
          <div className="-mt-2 flex flex-wrap gap-1.5">
            {topic.tags.map((t) => (
              <span key={t} className="chip tone-accent">
                {t}
              </span>
            ))}
          </div>
        )}
        {shown && latest && shown.id !== latest.id && (
          <Alert tone="info">
            Đang xem lần đánh giá ngày {new Date(shown.createdAt).toLocaleString('vi-VN')}.{' '}
            <button className="underline" onClick={() => setSelected(null)}>
              Về lần mới nhất
            </button>
          </Alert>
        )}

        <div className="flex items-center gap-1 border-b border-line">
          <TabButton on={tab === 'write'} onClick={() => setTab('write')}>
            <Icon name="pen" /> Bài viết
          </TabButton>
          <TabButton on={tab === 'english'} onClick={() => setTab('english')} disabled={!shown?.english && shown?.status !== 'READY'}>
            English
            {englishCount > 0 && <span className="chip tone-amber px-1.5">{englishCount}</span>}
          </TabButton>
          <span className="flex-1" />
          {tab === 'write' && (
            <button onClick={() => setPreview((p) => !p)} className="btn btn-ghost btn-xs">
              {preview ? <Icon name="pen" /> : <Icon name="book" />} {preview ? 'Sửa' : 'Preview'}
            </button>
          )}
          <span className="hint px-2">{update.isPending ? 'Đang lưu…' : content !== null && content === saved.current ? 'Đã lưu' : ''}</span>
        </div>

        {tab === 'write' &&
          (preview ? (
            <div className="min-h-[60vh] rounded-lg border border-line bg-surface p-5">
              {text.trim() ? <Markdown>{text}</Markdown> : <p className="text-sm text-fg-muted">Chưa có nội dung.</p>}
            </div>
          ) : (
            <textarea
              value={text}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  runEvaluate();
                }
              }}
              autoFocus={!text}
              maxLength={100_000}
              placeholder={
                'Write your article in English (Markdown).\n\n' +
                'E.g. "How I made our payment webhooks idempotent" — the problem, what you built, why this design, ' +
                'trade-offs, what you would do differently.\n\n' +
                'Or explain an architecture / technology as if a senior interviewer asked you about it.'
              }
              className="input min-h-[60vh] w-full resize-y font-mono text-[13.5px] leading-6"
            />
          ))}
        {tab === 'english' && (
          <InterviewEnglishView
            english={shown?.english ?? null}
            cardsSaved={shown?.cardsSaved ?? 0}
            onUseCorrected={(c) => {
              setContent(c);
              setTab('write');
              toast('Đã thay nội dung bằng bản đã sửa tiếng Anh.');
            }}
          />
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={runEvaluate} disabled={running || !text.trim()} className="btn btn-primary">
            <Icon name="sparkles" /> {running ? 'Đang đánh giá…' : scored.length ? 'Evaluate again' : 'Evaluate'}
          </button>
          <span className="hint">⌘/Ctrl+Enter · {text.trim() ? `${text.trim().split(/\s+/).length} từ` : ''}</span>
          <span className="flex-1" />
          <button onClick={() => setConfirmDelete(true)} className="btn btn-danger-ghost btn-sm">
            <Icon name="trash" /> Xoá
          </button>
        </div>
      </div>

      <div className="lg:sticky lg:top-8 lg:h-[calc(100vh-4rem)]">
        <InterviewPanel review={shown} evaluating={evaluate.isPending} />
      </div>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)}>
        <div className="space-y-4 p-5">
          <h2 className="text-base font-semibold text-fg">Xoá bài này?</h2>
          <p className="text-sm text-fg-muted">Bài viết và mọi lần đánh giá sẽ bị xoá. Các thẻ ôn tập đã tạo vẫn được giữ lại.</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmDelete(false)} className="btn btn-secondary">
              Huỷ
            </button>
            <button
              onClick={() =>
                remove.mutate(id, {
                  onSuccess: () => router.push('/english/interview'),
                  onError: (e) => toast((e as Error).message, 'error'),
                })
              }
              disabled={remove.isPending}
              className="btn btn-danger"
            >
              Xoá
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function TabButton({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cx(
        '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium disabled:opacity-40',
        on ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg',
      )}
    >
      {children}
    </button>
  );
}

function TitleField({ value, placeholder, onSave }: { value: string | null; placeholder: string; onSave: (t: string) => void }) {
  const [v, setV] = useState(value ?? '');
  return (
    <input
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() && v.trim() !== value && onSave(v.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      placeholder={placeholder}
      maxLength={255}
      className="min-w-0 flex-1 bg-transparent text-[22px] font-semibold leading-8 text-fg outline-none placeholder:text-base placeholder:font-normal placeholder:text-fg-subtle"
    />
  );
}
