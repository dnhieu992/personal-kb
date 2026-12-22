import {
  type DtRun,
  type DtRunScan,
  type DtSwingDay,
  type DtSwingRules,
  type DtSwingSizing,
  swingDay,
} from "@pkb/contracts";
import { cx } from "@/shared/ui/primitives";
import { ago, coin, formatPx, usdt, vnTime } from "../api";

/**
 * The top of the Signals tab: what the Swing Trader's last morning scan saw, in plain words. The agent in studio-hq
 * runs fixed rules on the daily candles (BTC's market gate, a breakout, a stop from the daily ATR, a trail) and
 * sends what it saw with its run; nothing is worked out here. A run from before the scan was sent shows its note only.
 */

const names = (symbols: string[]) => symbols.map(coin).join(", ");
const signed = (v: number, digits = 1) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
/** "21/12" from YYYY-MM-DD. */
const dayMonth = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

const HEAD: Record<DtSwingDay, { tone: string; dot: string }> = {
  gate_shut: { tone: "tone-amber", dot: "bg-warning-text" },
  no_breakout: { tone: "tone-gray", dot: "bg-fg-subtle" },
  no_room: { tone: "tone-amber", dot: "bg-warning-text" },
  setups: { tone: "tone-green", dot: "bg-success-text" },
};

/** The day's verdict as a title and one or two plain sentences. */
function verdict(scan: DtRunScan): { title: string; text: string } {
  const { gate: g, rules: r, slots, breakouts } = scan;
  const of = (state: DtRunScan["breakouts"][number]["state"]) =>
    breakouts.filter((b) => b.state === state).map((b) => b.symbol);
  const avg = `${g.maDays ?? r.gateMa ?? ""}-day average`;
  const day = swingDay(scan);
  if (day === "gate_shut")
    return {
      title: "Stand aside: no new buys today",
      text:
        g.ma === null || g.gapPct === null
          ? `There are not enough days yet to work out BTC's ${avg}, so the market gate stays shut.`
          : `BTC closed at ${formatPx(g.close)}, ${Math.abs(g.gapPct).toFixed(1)}% under its ${avg} (${formatPx(g.ma)}). The rules buy only while BTC closes above it. Setups already running keep their stop, target and exit.`,
    };
  const above =
    g.gapPct === null
      ? "The market gate is open"
      : `BTC is ${Math.abs(g.gapPct).toFixed(1)}% above its ${avg}, so buying is allowed`;
  const running = of("running");
  const again = running.length
    ? ` ${names(running)} broke out again, but ${running.length > 1 ? "their setups are" : "its setup is"} already running.`
    : "";
  if (day === "no_breakout")
    return {
      title: "No setup today",
      text: `${above}, but no ${running.length ? "other " : ""}coin closed above its ${r.breakout}-day high.${again}`,
    };
  if (day === "no_room")
    return {
      title: `No room: ${slots.used} of ${slots.max ?? "∞"} setups are running`,
      text: `${names(of("no_slot"))} broke out, but the rules follow at most ${slots.max} setups at once.${again}`,
    };
  const sent = of("sent");
  const left = of("no_slot");
  return {
    title: `${sent.length} new setup${sent.length > 1 ? "s" : ""} today: ${names(sent)}`,
    text: `${above}. Each is a limit buy at yesterday's close that waits up to ${r.fillDays} days to fill; Claude's review is on its row.${left.length ? ` No room left for ${names(left)}.` : ""}${again}`,
  };
}

/** BTC against its average on one line: the average in the middle, BTC left of it (no buys) or right (buys allowed). */
function GateBar({ gate }: { gate: DtRunScan["gate"] }) {
  if (gate.ma === null || gate.gapPct === null) return null;
  const SPAN = 30; // % either side of the average that the bar shows
  const at = 50 + (Math.max(-SPAN, Math.min(SPAN, gate.gapPct)) / SPAN) * 50;
  return (
    <div
      className="pt-6"
      role="img"
      aria-label={`BTC ${signed(gate.gapPct)} against its ${gate.maDays}-day average`}
    >
      <div className="relative h-2 rounded-full">
        <div className="absolute inset-y-0 left-0 w-1/2 rounded-l-full bg-danger-soft" />
        <div className="absolute inset-y-0 right-0 w-1/2 rounded-r-full bg-success-soft" />
        <div className="absolute -inset-y-1 left-1/2 w-px bg-fg-muted" />
        <div
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${at}%` }}
        >
          <span
            className={cx(
              "block h-3.5 w-3.5 rounded-full border-2 border-surface",
              gate.open ? "bg-success-text" : "bg-danger-text",
            )}
          />
          <span
            className={cx(
              "absolute bottom-5 whitespace-nowrap text-xs font-medium tabular-nums",
              at < 20
                ? "left-0"
                : at > 80
                  ? "right-0"
                  : "left-1/2 -translate-x-1/2",
            )}
          >
            BTC {formatPx(gate.close)} ({signed(gate.gapPct)})
          </span>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-3 text-2xs text-fg-subtle">
        <span>Below: no new buys</span>
        <span className="text-center tabular-nums">
          {gate.maDays}-day average {formatPx(gate.ma)}
        </span>
        <span className="text-right">Above: buys allowed</span>
      </div>
    </div>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-2xs font-medium uppercase tracking-wider text-fg-subtle">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/** The rules as numbered steps, with the numbers the agent actually runs. */
export function swingSteps(
  r: DtSwingRules,
  z: DtSwingSizing,
): { title: string; text: string }[] {
  const steps = [
    {
      title: "Market gate",
      text:
        r.gateMa === null
          ? "No gate: a breakout may be bought in any market."
          : `New buys only while BTC's daily close is above its ${r.gateMa}-day average. Below it: stand aside.`,
    },
    {
      title: "Signal",
      text: `A coin's daily candle closes above its highest high of the ${r.breakout} days before.`,
    },
    {
      title: "Buy",
      text: `A limit buy at that close. Not filled within ${r.fillDays} days: cancelled.`,
    },
    {
      title: "Stop and target",
      text: `Stop ${r.stopAtr} × the daily ATR under the buy, outside the day's noise.${r.tpR === null ? " No fixed target." : ` Target ${r.tpR} × that distance above (${r.tpR}R).`}`,
    },
  ];
  if (r.trailLow !== null)
    steps.push({
      title: "Early exit",
      text: `Sell when a daily candle closes under the lowest low of the ${r.trailLow} days before. Not placed on the exchange: close by hand when the morning note says so.`,
    });
  if (r.maxHoldDays !== null)
    steps.push({
      title: "Longest hold",
      text: `Sold after ${r.maxHoldDays} days whatever the price.`,
    });
  steps.push({
    title: "Size",
    text: `A stop-out costs ${z.riskPct}% of the trading capital (a wide stop means a small position, ${z.maxPosPct}% in one coin at most)${z.maxPositions === null ? "." : `; ${z.maxPositions} setups at once at most.`}`,
  });
  return steps;
}

/** One line always in view; the steps open under it. */
function Rules({ rules, sizing }: { rules: DtSwingRules; sizing: DtSwingSizing }) {
  const line = [
    `buy a ${rules.breakout}-day breakout`,
    rules.gateMa !== null && `only while BTC is above its ${rules.gateMa}-day average`,
    `stop ${rules.stopAtr} × ATR`,
    rules.tpR !== null && `target ${rules.tpR}R`,
    rules.trailLow !== null && `exit under the ${rules.trailLow}-day low`,
    `${sizing.riskPct}% of capital at risk per trade`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <details className="group border-t border-line">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <span className="shrink-0 font-medium">How it trades</span>
        <span className="min-w-0 flex-1 text-fg-muted">{line}</span>
        <span className="shrink-0 text-xs text-accent-text group-open:hidden">
          Show the steps
        </span>
        <span className="hidden shrink-0 text-xs text-accent-text group-open:inline">
          Hide
        </span>
      </summary>
      <ol className="grid gap-x-6 gap-y-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
        {swingSteps(rules, sizing).map((s, i) => (
          <li key={s.title} className="flex gap-2.5 text-sm">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-2xs font-semibold text-fg-muted">
              {i + 1}
            </span>
            <span>
              <span className="font-medium">{s.title}.</span>{" "}
              <span className="text-fg-muted">{s.text}</span>
            </span>
          </li>
        ))}
        <li className="flex gap-2.5 text-sm sm:col-span-2 lg:col-span-3">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-2xs font-semibold text-fg-muted">
            i
          </span>
          <span className="text-fg-muted">
            The code sets every price. Claude only reviews each setup against
            the news and the context (Take, Caution or Skip) and never changes a
            price.
          </span>
        </li>
      </ol>
    </details>
  );
}

function Note({ run }: { run: DtRun }) {
  if (!run.overview) return null;
  return (
    <details className="group border-t border-line">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <span className="shrink-0 font-medium">The agent&apos;s note</span>
        <span className="min-w-0 flex-1 truncate text-fg-muted">
          {run.model}
        </span>
        <span className="shrink-0 text-xs text-accent-text group-open:hidden">
          Read it
        </span>
        <span className="hidden shrink-0 text-xs text-accent-text group-open:inline">
          Hide
        </span>
      </summary>
      <p className="whitespace-pre-line px-4 pb-4 text-sm leading-relaxed text-fg-secondary">
        {run.overview}
      </p>
    </details>
  );
}

export function SwingToday({ run }: { run: DtRun | null }) {
  if (!run) return null;
  const stale = Date.now() - Date.parse(run.createdAt) > 26 * 3_600_000;
  const late = stale && (
    <p className="border-t border-line px-4 py-2.5 text-xs text-warning-text">
      The last run was {ago(run.createdAt)}: the agent has not scanned this
      morning, so this may be out of date.
    </p>
  );
  const scan = run.scan;
  if (!scan)
    return (
      <section className="card" aria-label="Latest run">
        <div className="px-4 py-3">
          <p className="eyebrow">Latest run · {vnTime(run.createdAt)}</p>
          <p className="mt-1 text-sm text-fg-muted">
            This run came without its scan. The next morning run shows the
            market gate, the day&apos;s breakouts and the rules here.
          </p>
        </div>
        {late}
        <Note run={run} />
      </section>
    );

  const day = swingDay(scan);
  const head = verdict(scan);
  const near = scan.coins
    .filter((c) => c.toBreakoutPct !== null && c.toBreakoutPct > 0)
    .slice(0, 5);
  return (
    <section className="card" aria-label="Today's scan">
      <div className="space-y-4 p-4">
        <div>
          <p className="eyebrow">
            Today · scanned the daily close of {dayMonth(scan.day)} (07:00
            Vietnam time) · run {vnTime(run.createdAt)}
          </p>
          <h2 className="mt-1.5 flex items-start gap-2 text-lg font-semibold leading-snug">
            <span
              className={cx(
                "mt-2 h-2.5 w-2.5 shrink-0 rounded-full",
                HEAD[day].dot,
              )}
            />
            {head.title}
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-fg-muted">
            {head.text}
          </p>
        </div>

        {scan.toClose.length > 0 && (
          <div className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm">
            <p className="font-semibold text-danger-text">
              Close by hand: the exit rule has already sold{" "}
              {scan.toClose.length > 1 ? "these" : "this"}, your real order is
              still open
            </p>
            <ul className="mt-1 space-y-0.5 tabular-nums">
              {scan.toClose.map((c) => (
                <li key={c.symbol}>
                  <span className="font-medium">{coin(c.symbol)}</span>: rule
                  exit at {formatPx(c.exitPrice)} · your {usdt(c.sizeUsdt)} buy
                  at {formatPx(c.boughtAt)}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-fg-muted">
              The agent never sells for you: close it in Order history.
            </p>
          </div>
        )}

        <GateBar gate={scan.gate} />

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Fact label="Market gate">
            <span
              className={cx(
                "chip",
                scan.gate.open ? "tone-green" : "tone-amber",
              )}
            >
              {scan.gate.open ? "Open: may buy" : "Shut: no new buys"}
            </span>
          </Fact>
          <Fact label="Setups running">
            {scan.slots.used} of {scan.slots.max ?? "∞"}
          </Fact>
          <Fact label="Breakouts today">
            {scan.breakouts.length
              ? names(scan.breakouts.map((b) => b.symbol))
              : "None"}
          </Fact>
          <Fact label="Coins scanned">{scan.coins.length}</Fact>
        </dl>

        {near.length > 0 && (
          <div>
            <p className="text-2xs font-medium uppercase tracking-wider text-fg-subtle">
              Nearest to a signal (rise needed to close above the{" "}
              {scan.rules.breakout}-day high)
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {near.map((c) => (
                <span
                  key={c.symbol}
                  className="chip tone-gray tabular-nums"
                  title={`${coin(c.symbol)} closed at ${formatPx(c.close)}`}
                >
                  <span className="font-semibold text-fg">
                    {coin(c.symbol)}
                  </span>
                  +{c.toBreakoutPct!.toFixed(1)}%
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      {late}
      <Rules rules={scan.rules} sizing={scan.sizing} />
      <Note run={run} />
    </section>
  );
}
