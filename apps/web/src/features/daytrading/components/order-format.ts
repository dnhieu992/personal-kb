/** How a position ended, shared by Order history's Orders and Positions views. */
export const REASON: Record<string, string> = {
  tp: "TP hit",
  sl: "SL hit",
  manual: "Closed by hand",
  sold: "Sold on exchange",
  cancelled: "Cancelled",
  expired: "Expired",
  rejected: "Rejected",
};

export const pnl = (v: number | null) =>
  v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)} USDT`;
export const tone = (v: number | null) =>
  (v ?? 0) > 0 ? "text-success-text" : (v ?? 0) < 0 ? "text-danger-text" : "";
export const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

/** Hours as "12.3h" under 100h, whole hours above. */
export const hours = (h: number) =>
  `${h < 100 ? h.toFixed(1) : Math.round(h)}h`;
