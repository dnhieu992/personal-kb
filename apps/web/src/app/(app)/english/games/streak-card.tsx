'use client';

import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/shared/ui/icons';
import { cx } from '@/shared/ui/kit';
import { Progress, sharedStreak, syncAllStores } from './progress';
import { DayState, FREEZE_EVERY, FREEZE_MAX, StreakInfo } from './streak';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/**
 * The streak shared by every game. Pass the page's own (fresh) progress so a round
 * just played counts before the other stores reload.
 */
export function useSharedStreak(own?: { key: string; progress: Progress | null }): StreakInfo {
  const [synced, setSynced] = useState(0);
  useEffect(() => {
    let live = true;
    void syncAllStores().then(() => live && setSynced((n) => n + 1));
    return () => {
      live = false;
    };
  }, []);
  const ownProgress = own?.progress;
  const ownKey = own?.key;
  return useMemo(
    () => sharedStreak(ownKey && ownProgress ? { key: ownKey, progress: ownProgress } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [synced, ownKey, ownProgress],
  );
}

function message(s: StreakInfo): string {
  if (s.playedToday) return s.days > 1 ? `Hôm nay đã giữ chuỗi ✓ — quay lại ngày mai để lên ${s.days + 1} ngày.` : 'Hôm nay đã bắt đầu chuỗi ✓ — chơi tiếp ngày mai để giữ lửa.';
  if (s.days > 0) return `Chơi 1 màn hôm nay để giữ chuỗi ${s.days} ngày.`;
  return 'Chơi 1 màn bất kỳ để bắt đầu chuỗi ngày.';
}

const DAY_STYLE: Record<DayState, string> = {
  played: 'bg-warning text-white',
  frozen: 'bg-info-soft text-info-text',
  today: 'border-2 border-dashed border-warning text-warning-text',
  missed: 'bg-muted text-fg-faint',
  future: 'border border-line text-fg-faint',
};

/** Flame + days, this week's calendar, and what to do today. */
export function StreakCard({ streak, className }: { streak: StreakInfo; className?: string }) {
  const lit = streak.days > 0;
  return (
    <div className={cx('card flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3', className)}>
      <div className="flex items-center gap-3">
        <span className={cx('flex h-11 w-11 items-center justify-center rounded-full', lit ? 'bg-warning-soft text-warning-text' : 'bg-muted text-fg-faint')}>
          <Icon name="flame" className={cx('h-6 w-6', lit && 'fill-current')} />
        </span>
        <div>
          <div className="text-lg font-semibold leading-tight text-fg">{streak.days} ngày</div>
          <div className="text-xs text-fg-muted">Chuỗi ngày{streak.best > streak.days ? ` · kỷ lục ${streak.best}` : ''}</div>
        </div>
      </div>

      <ol className="flex gap-1.5" aria-label="Tuần này">
        {streak.week.map((d, i) => (
          <li key={d.date} className="flex flex-col items-center gap-1" title={`${d.date}: ${LABEL[d.state]}`}>
            <span className="text-2xs text-fg-subtle">{WEEKDAYS[i]}</span>
            <span className={cx('flex h-7 w-7 items-center justify-center rounded-full text-xs', DAY_STYLE[d.state])}>
              {d.state === 'played' ? <Icon name="flame" className="h-3.5 w-3.5 fill-current" /> : d.state === 'frozen' ? '❄' : ''}
            </span>
          </li>
        ))}
      </ol>

      <div className="min-w-[200px] flex-1 text-sm">
        <p className={cx(streak.atRisk ? 'font-medium text-warning-text' : 'text-fg-secondary')}>{message(streak)}</p>
        <p
          className="mt-0.5 text-xs text-fg-muted"
          title={`Mỗi ${FREEZE_EVERY} ngày liên tiếp được 1 lượt đóng băng (tối đa ${FREEZE_MAX}). Lỡ đúng 1 ngày thì tự dùng 1 lượt, chuỗi không bị mất.`}
        >
          ❄ Đóng băng chuỗi: {streak.freezes}/{FREEZE_MAX}
          {streak.freezes === 0 && ` · đạt ${FREEZE_EVERY} ngày liên tiếp để nhận`}
        </p>
      </div>
    </div>
  );
}

const LABEL: Record<DayState, string> = {
  played: 'đã chơi',
  frozen: 'đóng băng',
  today: 'hôm nay — chưa chơi',
  missed: 'bỏ lỡ',
  future: 'sắp tới',
};
