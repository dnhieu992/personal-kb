import type { DtCandle, DtOrder } from "@pkb/contracts";
import { describe, expect, it } from "vitest";
import { buyText, extremes, isNarrow, lastMove, openBuys, openRange } from "./chart-view";

const bar = (o: number, h: number, l: number, c: number, i = 0): DtCandle => [i * 60_000, o, h, l, c, 1];

describe("openRange", () => {
  it("opens a wide chart on the last 120 bars", () => {
    expect(openRange({ count: 600, width: 1400 })).toEqual({ from: 479, to: 603 });
  });

  it("opens a phone on as many bars as stay readable, about 8px each", () => {
    const { from, to } = openRange({ count: 600, width: 336 });
    expect(to - from).toBe(42);
    expect(to).toBe(602);
  });

  it("goes back to the buy it was opened from when that is older", () => {
    expect(openRange({ count: 600, width: 1400, focusIdx: 300 })).toEqual({ from: 280, to: 603 });
  });

  it("on a phone, shows an old buy up close instead of squeezing every bar since", () => {
    const { from, to } = openRange({ count: 600, width: 336, focusIdx: 300 });
    expect(from).toBeLessThan(300);
    expect(to).toBeGreaterThan(300);
    expect(336 / (to - from)).toBeGreaterThanOrEqual(4);
  });

  it("on a phone, still ends on the last bar when the buy fits", () => {
    const { from, to } = openRange({ count: 600, width: 336, focusIdx: 550 });
    expect(from).toBeLessThan(550);
    expect(to).toBe(602);
  });

  it("does not start far before the first bar of a young coin", () => {
    expect(openRange({ count: 10, width: 1400 }).from).toBe(-2);
  });
});

describe("extremes", () => {
  const rows = [bar(5, 99, 1, 5), bar(5, 8, 4, 6), bar(6, 9, 5, 7), bar(7, 8, 3, 4), bar(4, 50, 2, 5)];

  it("finds the highest high and lowest low among the bars in view", () => {
    expect(extremes(rows, 1, 3)).toEqual({ high: { idx: 2, price: 9 }, low: { idx: 3, price: 3 } });
  });

  it("takes a range that runs past both ends or falls between bars", () => {
    expect(extremes(rows, -4.5, 12)).toEqual({ high: { idx: 0, price: 99 }, low: { idx: 0, price: 1 } });
    expect(extremes(rows, 0.4, 3.6)).toEqual({ high: { idx: 2, price: 9 }, low: { idx: 3, price: 3 } });
  });

  it("is null when no bar is in view", () => {
    expect(extremes(rows, 20, 30)).toBeNull();
    expect(extremes([], 0, 10)).toBeNull();
  });
});

describe("lastMove", () => {
  it("is the last close against the close before it", () => {
    expect(lastMove([bar(1, 1, 1, 100), bar(101, 120, 90, 110)])).toEqual({ price: 110, pct: 10, up: true });
    expect(lastMove([bar(1, 1, 1, 100), bar(80, 120, 80, 90)])).toEqual({ price: 90, pct: -10, up: false });
  });

  it("falls back to the bar's open when it is the only one", () => {
    expect(lastMove([bar(100, 120, 90, 105)])).toEqual({ price: 105, pct: 5, up: true });
  });

  it("is null without candles", () => {
    expect(lastMove([])).toBeNull();
  });
});

describe("openBuys", () => {
  const candles = [bar(1, 2, 1, 2, 0), bar(2, 3, 2, 3, 1), bar(3, 4, 3, 4, 2)];
  const at = (ms: number) => new Date(ms).toISOString();
  const order = (o: Partial<DtOrder>) => ({ id: "a", status: "open", filledAt: at(60_000), filledPrice: 2.5, ...o }) as DtOrder;

  it("marks an open position's buy on the candle it was filled in", () => {
    expect(openBuys([order({ filledAt: at(90_000) })], candles)).toEqual([{ idx: 1, price: 2.5, focus: false }]);
  });

  it("leaves past orders out, also the one the chart was opened from", () => {
    const sold = order({ id: "b", status: "closed", closedAt: at(120_000), exitPrice: 3 });
    expect(openBuys([sold], candles)).toEqual([]);
    expect(openBuys([sold], candles, "b")).toEqual([]);
  });

  it("leaves out a buy not filled yet, and one from before the first candle", () => {
    expect(openBuys([order({ filledAt: null, filledPrice: null })], candles)).toEqual([]);
    expect(openBuys([order({ filledAt: at(-1) })], candles)).toEqual([]);
  });

  it("gives them oldest first, the opened-from order in focus", () => {
    const rows = [order({ id: "new", filledAt: at(120_000) }), order({ id: "old", filledAt: at(0) })];
    expect(openBuys(rows, candles, "new").map((b) => [b.idx, b.focus])).toEqual([[0, false], [2, true]]);
  });
});

describe("buyText", () => {
  it("writes the price on a wide chart, only B on a phone, where the price scale has it", () => {
    expect(buyText({ price: 1234.5, focus: false }, false)).toBe("B 1,234.5");
    expect(buyText({ price: 1234.5, focus: false }, true)).toBe("B");
  });
  it("always writes the price of the order the chart was opened from", () => {
    expect(buyText({ price: 2, focus: true }, true)).toBe("B 2");
  });
});

describe("isNarrow", () => {
  it("is a phone's width, not a tablet's", () => {
    expect(isNarrow(390)).toBe(true);
    expect(isNarrow(768)).toBe(false);
  });
});
