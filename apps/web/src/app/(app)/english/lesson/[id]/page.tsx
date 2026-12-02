'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, LessonDetail } from '@/features/english/api';
import { AskAgentButton, AskAgentPanel, type AskContext } from '@/features/english/AskAgentPanel';
import { speak } from '@/features/english/course';
import { LessonNotesButton } from '@/features/english/LessonNotes';
import { Icon } from '@/shared/ui/icons';
import { Alert, cx, Loading, PageHeader } from '@/shared/ui/kit';
import { Practice } from './practice';
import { Listening } from './listening';
import { JourneyStrip } from '../../journey';

type Tab = 'theory' | 'vocab' | 'practice' | 'listening';

export default function LessonPage({ params }: { params: { id: string } }) {
  const [data, setData] = useState<LessonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('theory');
  const [quick, setQuick] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askAbout, setAskAbout] = useState<Omit<AskContext, 'section'> | null>(null);
  const closeAsk = useCallback(() => setAskOpen(false), []);

  const load = useCallback(() => {
    api.course
      .lesson(params.id)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [params.id]);

  useEffect(() => {
    setData(null);
    setTab('theory');
    setQuick(false);
    setAskOpen(false);
    setAskAbout(null);
    load();
  }, [load]);

  // A unit review has nothing to read first: open straight on the practice.
  const isReview = data?.lesson.kind === 'REVIEW';
  useEffect(() => {
    if (isReview) setTab('practice');
  }, [isReview]);

  // A lesson being (re)written: check back until it is ready.
  const pending = data?.lesson.status === 'GENERATING';
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [pending, load]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Loading label="Đang tải bài học…" />;

  const { lesson, unit } = data;
  const back = { href: `/english?level=${lesson.level}`, label: 'English for IT' };

  async function regenerate(confirm = true) {
    if (confirm && !window.confirm('Soạn lại bài này bằng AI? Nội dung hiện tại sẽ được thay (điểm của bạn vẫn giữ).')) return;
    await api.course.regenerate(lesson.id).catch((e) => setError((e as Error).message));
    load();
  }

  const header = (
    <PageHeader
      back={back}
      title={lesson.title}
      description={
        <>
          {lesson.level} · Unit {unit?.position} — {unit?.title} · {isReview ? 'Ôn tập cuối unit' : `Bài ${data.index}/${data.total}`}
        </>
      }
      actions={
        <>
          {lesson.status === 'READY' && !data.locked && (
            <>
              <LessonNotesButton lessonId={lesson.id} section={tab} />
              <AskAgentButton
                onClick={() => {
                  setAskAbout(null);
                  setAskOpen(true);
                }}
              />
            </>
          )}
          {lesson.bestScore !== null && (
            <span className={cx('chip px-2.5 py-1 text-[13px]', lesson.completedAt ? 'tone-green' : 'tone-amber')}>
              {lesson.completedAt && <Icon name="check" className="h-3.5 w-3.5" />} Cao nhất {lesson.bestScore}%
            </span>
          )}
          <span className="chip tone-gray px-2.5 py-1 text-[13px]">
            <Icon name="clock" className="h-3.5 w-3.5" /> {lesson.minutes} phút
          </span>
        </>
      }
    />
  );

  if (data.locked) {
    return (
      <>
        {header}
        <Alert tone="warning" title="Bài này chưa mở">
          Lộ trình đi lần lượt: các bài phía trước cần qua (hoặc đã vững trong test xếp lớp) thì bài này mới mở.
          {data.blockedBy && (
            <div className="mt-3">
              <Link href={`/english/lesson/${data.blockedBy.id}`} className="btn btn-secondary btn-sm">
                <Icon name="play" /> Học bài đang chặn: Unit {data.blockedBy.unit} · {data.blockedBy.title}
              </Link>
            </div>
          )}
        </Alert>
      </>
    );
  }

  if (lesson.status !== 'READY') {
    return (
      <>
        {header}
        {lesson.status === 'FAILED' ? (
          <Alert title="Soạn bài bị lỗi">
            {lesson.error}
            <div className="mt-3">
              <button onClick={() => regenerate(false)} className="btn btn-secondary btn-sm">
                <Icon name="refresh" /> Soạn lại
              </button>
            </div>
          </Alert>
        ) : lesson.status === 'PENDING' ? (
          <Alert tone="info" title="Bài này chưa được soạn">
            Nội dung được AI soạn một lần rồi lưu lại. Bấm để soạn ngay (khoảng 1 phút).
            <div className="mt-3">
              <button onClick={() => regenerate(false)} className="btn btn-secondary btn-sm">
                <Icon name="sparkles" /> Soạn bài này
              </button>
            </div>
          </Alert>
        ) : (
          <div className="card p-6">
            <Loading label="AI đang soạn bài này… khoảng 1 phút." />
          </div>
        )}
      </>
    );
  }

  const tabs: { id: Tab; label: string; count?: number }[] = isReview
    ? [{ id: 'practice', label: 'Bài ôn tập', count: lesson.exercises?.length }]
    : [
        { id: 'theory', label: '1. Kiến thức' },
        { id: 'vocab', label: '2. Từ vựng', count: lesson.vocab?.length },
        { id: 'practice', label: '3. Luyện tập', count: lesson.exercises?.length },
        { id: 'listening', label: '4. Nghe hiểu' },
      ];

  const SECTION_LABEL: Record<Tab, string> = {
    theory: 'Kiến thức',
    vocab: 'Từ vựng',
    practice: 'Luyện tập',
    listening: 'Nghe hiểu',
  };
  const askContext: AskContext = askAbout && tab === 'practice'
    ? { section: 'practice', ...askAbout }
    : { section: tab, label: `${lesson.title} · ${SECTION_LABEL[tab]}` };

  return (
    <div className={cx('w-full transition-[padding]', askOpen && 'sm:pr-[26rem]')}>
      <AskAgentPanel lessonId={lesson.id} open={askOpen} context={askContext} onClose={closeAsk} />
      {header}
      <JourneyStrip journey={data.journey} />

      {isReview && (
        <Alert tone="info" title="Ôn tập cuối unit" className="mb-5">
          {lesson.exercises?.length} câu trộn từ mọi bài trong unit, khó hơn bài luyện thường. Đạt ≥ {data.passScore}% là
          xong unit. Sai câu nào thì xem lại bài của điểm ngữ pháp đó.
        </Alert>
      )}

      {data.mastery === 'mastered' && !lesson.completedAt && (
        <Alert tone="success" title="Bạn đã làm đúng điểm ngữ pháp này trong test xếp lớp" className="mb-5">
          Làm kiểm tra nhanh {Math.min(6, (lesson.exercises ?? []).filter((e) => ['mcq', 'gap', 'order', 'fix'].includes(e.type)).length)} câu khó
          nhất, đạt ≥ {data.quickPassScore}% là qua bài (từ vựng của bài vẫn vào hàng ôn thẻ). Muốn học kỹ thì cứ học như
          bình thường.
          <div className="mt-3">
            <button
              onClick={() => {
                setQuick(true);
                setTab('practice');
              }}
              className="btn btn-secondary btn-sm"
            >
              <Icon name="target" /> Kiểm tra nhanh
            </button>
          </div>
        </Alert>
      )}
      {data.mastery === 'weak' && !lesson.completedAt && (
        <Alert tone="warning" title="Điểm cần củng cố" className="mb-5">
          Bạn làm sai điểm này trong test xếp lớp — đọc kỹ phần Kiến thức, nhất là “Lỗi hay gặp”, trước khi luyện tập.
        </Alert>
      )}
      {data.points.length > 0 && (
        <p className="mb-4 text-xs text-fg-subtle">
          Khung chuẩn: {data.points.map((p) => `${p.level} · ${p.name}`).join(' — ')} (British Council – EAQUALS Core
          Inventory)
        </p>
      )}

      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id);
              setAskAbout(null);
              if (t.id === 'practice') setQuick(false);
            }}
            className={cx(
              '-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium transition',
              tab === t.id ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg',
            )}
          >
            {t.label}
            {t.count ? <span className="ml-1.5 text-xs text-fg-subtle">{t.count}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'theory' && (
        <div className="space-y-6">
          <div className="card p-4">
            <p className="eyebrow mb-1">Mục tiêu</p>
            <p className="text-sm text-fg-secondary">{lesson.objective}</p>
            {lesson.intro && <p className="mt-2 text-sm text-fg-muted">{lesson.intro}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="chip tone-violet">{lesson.grammar}</span>
              <span className="chip tone-sky">{lesson.vocabTheme}</span>
            </div>
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <article className="prose-kb card min-w-0 p-5 text-[14.5px] md:p-6">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{lesson.theory ?? ''}</ReactMarkdown>
          </article>

          {!!lesson.phrases?.length && (
            <section className="xl:sticky xl:top-4 xl:self-start">
              <h2 className="section-title mb-3">Mẫu câu dùng ngay</h2>
              <ul className="card divide-y divide-line">
                {lesson.phrases.map((p) => (
                  <li key={p.en} className="flex items-start gap-3 p-3">
                    <SpeakButton text={p.en} />
                    <div>
                      <p className="text-sm font-medium text-fg">{p.en}</p>
                      <p className="text-[13px] text-fg-muted">{p.vi}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          </div>

          <div className="flex justify-end">
            <button onClick={() => setTab('vocab')} className="btn btn-primary">
              Tiếp: Từ vựng <Icon name="arrow-right" />
            </button>
          </div>
        </div>
      )}

      {tab === 'vocab' && (
        <div className="space-y-6">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {(lesson.vocab ?? []).map((v) => (
              <li key={v.word} className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[15px] font-semibold text-fg">{v.word}</p>
                    <p className="text-xs text-fg-subtle">
                      {v.ipa} · <span className="italic">{v.pos}</span>
                    </p>
                  </div>
                  <SpeakButton text={v.word} />
                </div>
                <p className="mt-2 text-sm text-fg-secondary">{v.meaning}</p>
                <button
                  onClick={() => speak(v.example)}
                  className="mt-1 text-left text-[13px] italic text-fg-muted hover:text-fg"
                  title="Nghe câu ví dụ"
                >
                  “{v.example}”
                </button>
              </li>
            ))}
          </ul>
          <div className="flex justify-between">
            <button onClick={() => setTab('theory')} className="btn btn-ghost">
              <Icon name="chevron-left" /> Kiến thức
            </button>
            <button onClick={() => setTab('practice')} className="btn btn-primary">
              Tiếp: Luyện tập <Icon name="arrow-right" />
            </button>
          </div>
        </div>
      )}

      {tab === 'practice' && quick && (
        <p className="mb-3 flex items-center gap-2 text-[13px] text-fg-muted">
          <span className="chip tone-green">Kiểm tra nhanh</span> Cần ≥ {data.quickPassScore}% để qua bài.
        </p>
      )}
      {tab === 'practice' && (
        <Practice
          key={`${lesson.id}-${quick}`}
          detail={data}
          quick={quick}
          onFinished={load}
          onReview={isReview ? undefined : () => setTab('theory')}
          onAsk={(about) => {
            setAskAbout(about);
            setAskOpen(true);
          }}
        />
      )}

      {tab === 'listening' && !isReview && <Listening lessonId={lesson.id} />}

      <div className="mt-12 flex items-center justify-between border-t border-line pt-4 text-[13px]">
        {data.prevId ? (
          <Link href={`/english/lesson/${data.prevId}`} className="link">
            ← Bài trước
          </Link>
        ) : (
          <span />
        )}
        <button onClick={() => regenerate()} className="btn btn-ghost btn-xs text-fg-subtle" title="Nội dung có lỗi? Để AI soạn lại.">
          <Icon name="refresh" /> Soạn lại bài
        </button>
      </div>
    </div>
  );
}

function SpeakButton({ text }: { text: string }) {
  return (
    <button
      onClick={() => speak(text)}
      className="btn btn-ghost btn-icon btn-sm shrink-0 text-fg-muted"
      title="Nghe phát âm"
      aria-label={`Nghe: ${text}`}
    >
      <Icon name="volume" />
    </button>
  );
}
