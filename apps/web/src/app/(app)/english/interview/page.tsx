'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { scoreTone, useCreateInterviewTopic, useInterviewTopics } from '@/features/english/interview';
import { Icon } from '@/shared/ui/icons';
import { Alert, cx, EmptyState, Loading, PageHeader } from '@/shared/ui/kit';
import { toast } from '@/shared/ui/toast';

export default function InterviewListPage() {
  const router = useRouter();
  const q = useInterviewTopics();
  const create = useCreateInterviewTopic();

  function newTopic() {
    create.mutate(undefined, {
      onSuccess: (t) => router.push(`/english/interview/${t.id}`),
      onError: (e) => toast((e as Error).message, 'error'),
    });
  }

  const addButton = (
    <button onClick={newTopic} disabled={create.isPending} className="btn btn-primary">
      <Icon name="plus" /> New topic
    </button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Interview Check"
        back={{ href: '/english', label: 'English for IT' }}
        description="Viết bài kỹ thuật bằng tiếng Anh (việc bạn làm, kiến trúc, công nghệ) — một senior engineer review, chấm điểm theo chuẩn Senior và phỏng vấn lại bạn. Lỗi tiếng Anh tự vào phần ôn tập."
        actions={addButton}
      />

      {q.isPending && <Loading />}
      {q.error && <Alert title="Không tải được danh sách.">{(q.error as Error).message}</Alert>}
      {q.data?.length === 0 && (
        <EmptyState
          icon="briefcase"
          title="Chưa có bài nào"
          description="Chọn một việc bạn đã làm hoặc một công nghệ bạn nắm, viết lại bằng tiếng Anh như đang giải thích cho người phỏng vấn."
          action={addButton}
        />
      )}

      {!!q.data?.length && (
        <ul className="card divide-y divide-line overflow-hidden">
          {q.data.map((t) => (
            <li key={t.id}>
              <Link href={`/english/interview/${t.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-subtle">
                <div className="min-w-0 flex-1">
                  <p className={cx('truncate text-sm font-medium', t.title ? 'text-fg' : 'text-fg-muted')}>
                    {t.title ?? (t.excerpt || 'Untitled draft')}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-subtle">
                    {!t.reviewCount && t.latestStatus !== 'PENDING' && <span className="chip tone-gray">Draft</span>}
                    {t.latestStatus === 'PENDING' && <span className="chip tone-violet animate-pulse">Reviewing…</span>}
                    {t.tags.map((tag) => (
                      <span key={tag} className="chip tone-accent">
                        {tag}
                      </span>
                    ))}
                    <span>
                      {t.reviewCount > 0 && `${t.reviewCount} lần đánh giá · `}
                      {new Date(t.updatedAt).toLocaleDateString('vi-VN')}
                    </span>
                  </div>
                </div>
                {t.latestScore != null && (
                  <span className={cx('chip px-2.5 py-1 text-sm font-semibold tabular-nums', scoreTone(t.latestScore))}>{t.latestScore}</span>
                )}
                <Icon name="chevron-right" className="h-4 w-4 shrink-0 text-fg-subtle" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
