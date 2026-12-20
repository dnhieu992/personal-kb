import type { DtPriceDay } from "@pkb/contracts";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, cx } from "@/shared/ui/primitives";
import { coin, formatPx, useDtPriceDays } from "../api";
import { Stat } from "./Stat";

/** Days asked for: what the 90d column covers. */
const DAYS = 90;
/** Drops counted in the summary: days whose low fell more than this % below their open. */
const DROPS = [5, 10, 15, 20];

const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
const closePct = (d: DtPriceDay) => ((d.close - d.open) / d.open) * 100;
const rangePct = (d: DtPriceDay) => ((d.high - d.low) / d.open) * 100;
const avg = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

const WEEKDAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  timeZone: "UTC",
});
/** "20/12" and "Sat" for a UTC day. */
const dayLabel = (day: string) => {
  const [, m, d] = day.split("-");
  return {
    date: `${d}/${m}`,
    weekday: WEEKDAY.format(new Date(`${day}T00:00:00Z`)),
  };
};

/** The days as CSV, oldest first, for a spreadsheet or a script. */
function downloadCsv(symbol: string, days: DtPriceDay[]) {
  const head = "day,open,high,low,close,up_pct,down_pct,close_pct,range_pct";
  const lines = [...days]
    .reverse()
    .map((d) =>
      [
        d.day,
        d.open,
        d.high,
        d.low,
        d.close,
        d.upPct,
        d.downPct,
        closePct(d).toFixed(4),
        rangePct(d).toFixed(4),
      ].join(","),
    );
  const url = URL.createObjectURL(
    new Blob([[head, ...lines].join("\n")], { type: "text/csv" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${symbol}-daily-${days[days.length - 1].day}_${days[0].day}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * One day's move on a shared scale: the open is the line, red runs down to the low, green up to the high, the dot
 * is the close. `down` / `up` are the widest moves of all the days shown, so every row reads on the same scale.
 */
function RangeBar({
  d,
  down,
  up,
}: {
  d: DtPriceDay;
  down: number;
  up: number;
}) {
  const span = down + up || 1;
  const zero = (down / span) * 100;
  const left = zero - (Math.abs(d.downPct) / span) * 100;
  const right = zero + (d.upPct / span) * 100;
  const close = Math.min(100, Math.max(0, zero + (closePct(d) / span) * 100));
  return (
    <div
      className="relative h-5 w-full min-w-[9rem]"
      aria-label={`Low ${pct(d.downPct)}, high ${pct(d.upPct)}, close ${pct(closePct(d))} from the open`}
    >
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line" />
      <div
        className="absolute top-1/2 h-2 -translate-y-1/2 rounded-l-sm bg-danger/70"
        style={{ left: `${left}%`, width: `${zero - left}%` }}
      />
      <div
        className="absolute top-1/2 h-2 -translate-y-1/2 rounded-r-sm bg-success/70"
        style={{ left: `${zero}%`, width: `${right - zero}%` }}
      />
      <div
        className="absolute inset-y-0 w-px bg-fg-muted"
        style={{ left: `${zero}%` }}
      />
      <div
        className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-fg"
        style={{ left: `${close}%` }}
      />
    </div>
  );
}

/** A price with its % from the day's open under it. */
function PxPct({ px, p }: { px: number; p: number }) {
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span>{formatPx(px)}</span>
      <span
        className={cx(
          "text-2xs",
          p > 0
            ? "text-success-text"
            : p < 0
              ? "text-danger-text"
              : "text-fg-subtle",
        )}
      >
        {pct(p)}
      </span>
    </span>
  );
}

/**
 * A coin's daily history, newest first: each UTC day's open, high and low (with their % from that day's open),
 * close, and a bar of the day's move on one scale for all days. Averages and how many days fell more than 5 / 10 /
 * 15 / 20 % below their open on top; the days download as CSV.
 */
export function PriceHistoryDialog({
  symbol,
  onClose,
}: {
  symbol: string;
  onClose: () => void;
}) {
  const q = useDtPriceDays(symbol, DAYS);
  const days = q.data ?? [];
  const down = Math.max(0, ...days.map((d) => Math.abs(d.downPct)));
  const up = Math.max(0, ...days.map((d) => d.upPct));
  const widest = days.length
    ? days.reduce((a, b) => (rangePct(b) > rangePct(a) ? b : a))
    : null;
  const closedUp = days.filter((d) => d.close > d.open).length;

  return (
    <Dialog open onClose={onClose} wide>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 pr-8">
          <div>
            <h2 className="text-base font-semibold">
              {coin(symbol)} · daily price history
            </h2>
            <p className="mt-1 text-xs text-fg-muted">
              Each UTC day from Binance: how high and how low the price went
              against that day&apos;s open.
              {days.length > 0 && ` Last ${days.length} days, newest first.`}
            </p>
          </div>
          <Button
            size="sm"
            disabled={!days.length}
            onClick={() => downloadCsv(symbol, days)}
            title="Every day shown, oldest first: open, high, low, close and the % from the open"
          >
            <Icon name="external" /> CSV
          </Button>
        </div>

        {q.isLoading ? (
          <Loading />
        ) : q.error ? (
          <Alert>Could not load the history: {errorMessage(q.error)}</Alert>
        ) : !days.length ? (
          <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-sm text-fg-muted">
            No days recorded yet: they are written every day at 00:00 UTC.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-subtle px-3 py-2.5 sm:grid-cols-5">
              <Stat label="Avg high">
                <span className="text-success-text">
                  {pct(avg(days.map((d) => d.upPct)))}
                </span>
              </Stat>
              <Stat label="Avg low">
                <span className="text-danger-text">
                  {pct(avg(days.map((d) => d.downPct)))}
                </span>
              </Stat>
              <Stat label="Avg range">
                <span title="High − low, against the open">
                  {avg(days.map(rangePct)).toFixed(2)}%
                </span>
              </Stat>
              <Stat label="Green days">
                <span title="Days that closed above their open">
                  {closedUp} / {days.length}
                </span>
              </Stat>
              <Stat label="Widest swing">
                <span title="The day whose high − low was the biggest, against its open">
                  {widest &&
                    `${dayLabel(widest.day).date} · ${rangePct(widest).toFixed(2)}%`}
                </span>
              </Stat>
            </dl>

            <section className="space-y-2">
              <p className="text-xs font-medium text-fg-muted">
                Days the price fell more than … below that day&apos;s open (open
                → low)
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {DROPS.map((t) => {
                  const n = days.filter((d) => d.downPct < -t).length;
                  const share = (n / days.length) * 100;
                  return (
                    <div
                      key={t}
                      className="rounded-lg border border-line px-3 py-2.5"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-fg-muted">&gt; {t}%</span>
                        <span className="text-2xs tabular-nums text-fg-subtle">
                          {share.toFixed(0)}% of days
                        </span>
                      </div>
                      <p
                        className={cx(
                          "mt-1 text-xl font-semibold tabular-nums",
                          n > 0 ? "text-danger-text" : "text-fg-subtle",
                        )}
                      >
                        {n}{" "}
                        <span className="text-xs font-normal text-fg-muted">
                          {n === 1 ? "day" : "days"}
                        </span>
                      </p>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
                        <div
                          className="h-full rounded-full bg-danger/70"
                          style={{ width: `${share}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-fg-subtle">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-px bg-fg-muted" /> open
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-3 rounded-sm bg-success/70" /> up to the
                high
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-3 rounded-sm bg-danger/70" /> down to the
                low
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-fg" /> close
              </span>
              <span>· % are from that day&apos;s open</span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-sm tabular-nums">
                <thead className="bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
                  <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2">
                    <th className="text-left">Day</th>
                    <th className="text-right">Open</th>
                    <th className="text-right">High</th>
                    <th className="text-right">Low</th>
                    <th className="text-right">Close</th>
                    <th className="w-[38%] text-left">Move from the open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {days.map((d) => {
                    const l = dayLabel(d.day);
                    return (
                      <tr
                        key={d.day}
                        className={cx(
                          "[&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2",
                          (l.weekday === "Sat" || l.weekday === "Sun") &&
                            "bg-subtle/40",
                        )}
                      >
                        <td>
                          <span className="font-medium">{l.date}</span>{" "}
                          <span className="text-xs text-fg-subtle">
                            {l.weekday}
                          </span>
                        </td>
                        <td className="text-right">{formatPx(d.open)}</td>
                        <td className="text-right">
                          <PxPct px={d.high} p={d.upPct} />
                        </td>
                        <td className="text-right">
                          <PxPct px={d.low} p={d.downPct} />
                        </td>
                        <td className="text-right">
                          <PxPct px={d.close} p={closePct(d)} />
                        </td>
                        <td>
                          <RangeBar d={d} down={down} up={up} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
