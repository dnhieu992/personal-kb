'use client';

import type { CreateLessonNoteInput, LessonNote, LessonNoteSection } from '@pkb/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '@/shared/http';

/** Lesson notes client (isolated English module: /api/english/notes). */
export const notesApi = {
  list: (f: NotesFilter = {}) => http.get<LessonNote[]>('/english/notes', f),
  create: (input: CreateLessonNoteInput) => http.post<LessonNote>('/english/notes', input),
  update: (id: string, content: string) => http.patch<LessonNote>(`/english/notes/${id}`, { content }),
  remove: (id: string) => http.del<{ deleted: boolean }>(`/english/notes/${id}`),
};

export const notesKeys = {
  all: ['english', 'notes'] as const,
  list: (f: NotesFilter = {}) => ['english', 'notes', f.lessonId ?? '', f.section ?? ''] as const,
};

/** Narrow the list to one lesson and/or one section (e.g. `review`). */
export type NotesFilter = { lessonId?: string; section?: LessonNoteSection };

export const useLessonNotes = (filter: NotesFilter = {}, enabled = true) =>
  useQuery({ queryKey: notesKeys.list(filter), queryFn: () => notesApi.list(filter), enabled });

export function useCreateLessonNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notesApi.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: notesKeys.all }),
  });
}

export function useUpdateLessonNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) => notesApi.update(id, content),
    onSuccess: () => qc.invalidateQueries({ queryKey: notesKeys.all }),
  });
}

export function useDeleteLessonNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notesApi.remove,
    onSuccess: () => qc.invalidateQueries({ queryKey: notesKeys.all }),
  });
}

export const SECTION_LABEL: Record<LessonNoteSection, string> = {
  theory: 'Kiến thức',
  vocab: 'Từ vựng',
  practice: 'Luyện tập',
  listening: 'Nghe hiểu',
  review: 'Ôn tập',
};

/** "vừa xong", "5 phút trước", "3 giờ trước", then the clock time / date. */
export function relativeTime(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  const s = Math.round((now - d.getTime()) / 1000);
  if (s < 45) return 'vừa xong';
  if (s < 3600) return `${Math.round(s / 60)} phút trước`;
  if (s < 6 * 3600) return `${Math.round(s / 3600)} giờ trước`;
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

/** The day header of the activity log: Hôm nay / Hôm qua / Thứ Hai, 30/11/2026. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const key = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (key(d) === key(now)) return 'Hôm nay';
  if (key(d) === key(y)) return 'Hôm qua';
  const s = d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
