'use client';

import { useState } from 'react';
import { cx, Tag } from '@/shared/ui/primitives';
import { useTagNames } from '../queries';

const clean = (s: string) => s.trim().toLowerCase().replace(/^#+/, '').replace(/\s+/g, ' ');

/**
 * Chip-style tag editor with suggestions from every existing tag (notes + tasks share one
 * vocabulary). Enter or comma adds, Backspace on an empty input removes the last tag.
 */
export function TagInput({
  value,
  onChange,
  placeholder = 'add tag…',
  className,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  className?: string;
}) {
  const names = useTagNames();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [hi, setHi] = useState(0);

  const q = clean(text);
  const suggestions = q
    ? (names.data ?? []).filter((n) => n.includes(q) && !value.includes(n)).slice(0, 8)
    : [];

  function add(raw: string) {
    const t = clean(raw);
    if (t && !value.includes(t) && value.length < 30) onChange([...value, t]);
    setText('');
    setHi(0);
  }

  return (
    <div className={cx('relative', className)}>
      <div className="input flex min-h-9 flex-wrap items-center gap-1.5 py-1">
        {value.map((t) => (
          <span key={t} className="flex items-center">
            <Tag name={`${t} ×`} onClick={() => onChange(value.filter((x) => x !== t))} />
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(',')) add(v.slice(0, -1));
            else {
              setText(v);
              setHi(0);
            }
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (text.trim()) add(text);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(suggestions[hi] ?? text);
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1));
            } else if (e.key === 'ArrowDown' && suggestions.length) {
              e.preventDefault();
              setHi((h) => (h + 1) % suggestions.length);
            } else if (e.key === 'ArrowUp' && suggestions.length) {
              e.preventDefault();
              setHi((h) => (h - 1 + suggestions.length) % suggestions.length);
            } else if (e.key === 'Escape') {
              setText('');
            }
          }}
          placeholder={value.length ? '' : placeholder}
          className="min-w-[6rem] flex-1 bg-transparent text-sm outline-none"
        />
      </div>
      {focused && suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-md border border-line bg-surface py-1 text-sm shadow-lg">
          {suggestions.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                // mousedown, not click: the input's blur would otherwise add the half-typed text first
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(s);
                }}
                className={cx('block w-full px-3 py-1.5 text-left', i === hi ? 'bg-subtle' : 'hover:bg-subtle')}
              >
                #{s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
