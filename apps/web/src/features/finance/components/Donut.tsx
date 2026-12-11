'use client';

import { useState } from 'react';
import { formatUsd } from '../format';

export const PALETTE = ['#60a5fa', '#34d399', '#fbbf24', '#f87171', '#a78bfa', '#22d3ee', '#fb923c', '#818cf8', '#f472b6', '#4ade80', '#facc15', '#38bdf8'];

/** SVG ring chart (no chart library in the app): one arc per slice, hover shows the value in the middle. */
export function Donut({ slices, size = 150 }: { slices: { name: string; value: number }[]; size?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const r = 36;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const active = hover != null ? slices[hover] : null;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label="Asset allocation">
      <circle cx="50" cy="50" r={r} fill="none" strokeWidth="14" className="stroke-emphasis" />
      {total > 0 &&
        slices.map((s, i) => {
          const len = (s.value / total) * c;
          const el = (
            <circle
              key={s.name}
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={PALETTE[i % PALETTE.length]}
              strokeWidth={hover === i ? 17 : 14}
              strokeDasharray={`${Math.max(0, len - 0.6)} ${c - Math.max(0, len - 0.6)}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className="cursor-pointer transition-all"
            />
          );
          offset += len;
          return el;
        })}
      <text x="50" y="47" textAnchor="middle" className="fill-fg-muted" style={{ fontSize: 7 }}>
        {active ? active.name : 'Total'}
      </text>
      <text x="50" y="57" textAnchor="middle" className="fill-fg font-semibold" style={{ fontSize: 8 }}>
        {formatUsd(active ? active.value : total).replace(/\.\d+$/, '')}
      </text>
    </svg>
  );
}
