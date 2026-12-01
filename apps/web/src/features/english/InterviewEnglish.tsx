'use client';

import type { InterviewEnglish, InterviewEnglishChange } from '@pkb/contracts';
import { useState } from 'react';
import { Icon } from '@/shared/ui/icons';
import { cx } from '@/shared/ui/kit';

const KIND: Record<InterviewEnglishChange['kind'], { label: string; tone: string; mark: string }> = {
  grammar: { label: 'Ngữ pháp', tone: 'tone-red', mark: 'bg-red-500/15 decoration-red-500' },
  vocab: { label: 'Từ vựng', tone: 'tone-violet', mark: 'bg-violet-500/15 decoration-violet-500' },
  vietnamese: { label: 'Tiếng Việt', tone: 'tone-amber', mark: 'bg-amber-500/20 decoration-amber-500' },
  spelling: { label: 'Chính tả', tone: 'tone-sky', mark: 'bg-sky-500/15 decoration-sky-500' },
  style: { label: 'Diễn đạt', tone: 'tone-teal', mark: 'bg-teal-500/15 decoration-teal-500' },
};

type Segment = { text: string; change?: InterviewEnglishChange; n?: number };

/** Split the corrected article into plain text and the replacements, found in reading order. */
function segments(corrected: string, changes: InterviewEnglishChange[]): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  changes.forEach((c, i) => {
    if (!c.replacement) return;
    const hit = corrected.indexOf(c.replacement, at);
    if (hit < 0) return;
    if (hit > at) out.push({ text: corrected.slice(at, hit) });
    out.push({ text: c.replacement, change: c, n: i + 1 });
    at = hit + c.replacement.length;
  });
  if (at < corrected.length) out.push({ text: corrected.slice(at) });
  return out;
}

/**
 * The English tab: the article with the fixes applied and highlighted. Hover/click a highlight for
 * what was written and why. Fixes the AI judged worth remembering went to /english/review.
 */
export function InterviewEnglishView({
  english,
  cardsSaved,
  onUseCorrected,
}: {
  english: InterviewEnglish | null;
  cardsSaved: number;
  onUseCorrected: (text: string) => void;
}) {
  const [active, setActive] = useState<number | null>(null);
  if (!english) {
    return <p className="py-10 text-center text-sm text-fg-muted">Phần soát tiếng Anh không chạy được lần này. Đánh giá lại để thử tiếp.</p>;
  }
  if (!english.changes.length) {
    return (
      <p className="py-10 text-center text-sm text-fg-muted">
        <Icon name="check" className="mr-1 inline h-4 w-4 text-success" /> Không có lỗi tiếng Anh nào. Tốt lắm!
      </p>
    );
  }
  const segs = segments(english.corrected, english.changes);
  const current = active != null ? english.changes[active - 1] : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-fg-muted">{english.changes.length} chỗ sửa</span>
        {cardsSaved > 0 && (
          <span className="chip tone-green">
            <Icon name="cards" className="h-3 w-3" /> {cardsSaved} thẻ đã vào Ôn tập
          </span>
        )}
        <span className="flex-1" />
        <button onClick={() => onUseCorrected(english.corrected)} className="btn btn-secondary btn-xs">
          <Icon name="check" /> Dùng bản đã sửa
        </button>
      </div>

      <div className="whitespace-pre-wrap break-words rounded-lg border border-line bg-surface p-4 font-mono text-[13px] leading-6 text-fg-secondary">
        {segs.map((s, i) =>
          s.change ? (
            <mark
              key={i}
              onMouseEnter={() => setActive(s.n!)}
              onClick={() => setActive(s.n!)}
              title={`${s.change.original} → ${s.change.replacement}\n${s.change.note}`}
              className={cx(
                'cursor-pointer rounded px-0.5 text-fg underline decoration-2 underline-offset-2',
                KIND[s.change.kind].mark,
                active === s.n && 'ring-2 ring-accent/60',
              )}
            >
              {s.text}
            </mark>
          ) : (
            <span key={i}>{s.text}</span>
          ),
        )}
      </div>

      {current && (
        <div className="card p-3 text-sm">
          <div className="mb-1 flex items-center gap-2">
            <span className={cx('chip', KIND[current.kind].tone)}>{KIND[current.kind].label}</span>
            {current.remember && <span className="chip tone-green">→ Ôn tập</span>}
          </div>
          <p>
            <span className="text-danger-text line-through">{current.original}</span> → <span className="font-medium text-fg">{current.replacement}</span>
          </p>
          <p className="mt-1 text-fg-muted">{current.note}</p>
        </div>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer text-fg-muted">Tất cả chỗ sửa</summary>
        <ol className="mt-2 space-y-1.5">
          {english.changes.map((c, i) => (
            <li key={i} className="flex gap-2">
              <span className={cx('chip h-fit shrink-0', KIND[c.kind].tone)}>{KIND[c.kind].label}</span>
              <span>
                <span className="text-danger-text line-through">{c.original}</span> → <span className="text-fg">{c.replacement}</span>
                <span className="block text-xs text-fg-muted">{c.note}</span>
              </span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
