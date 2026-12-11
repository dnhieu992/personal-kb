export function formatUsd(v: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(v);
}

export function formatSignedUsd(v: number): string {
  return `${v >= 0 ? '+' : ''}${formatUsd(v)}`;
}

/** Prices span $0.000003 to $100k: more decimals the smaller the price. */
export function formatPrice(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const max = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 10;
  return `$${new Intl.NumberFormat('en-US', { minimumFractionDigits: abs >= 1 ? 2 : 0, maximumFractionDigits: max }).format(v)}`;
}

export function formatAmount(v: number, coin?: string): string {
  const s = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(v);
  return coin ? `${s} ${coin}` : s;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Value for <input type="datetime-local"> in the browser's timezone. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const pnlClass = (v: number) => (v >= 0 ? 'text-success-text' : 'text-danger-text');
