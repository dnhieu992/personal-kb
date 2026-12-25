import type {
  DtBacktestReport,
  DtBacktestSegment,
  DtBacktestTrade,
} from "@pkb/contracts";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx, Select } from "@/shared/ui/primitives";
import {
  coin,
  formatPx,
  useDtBacktest,
  useDtBacktests,
  usdt,
} from "../api";
import { Chip } from "./Chip";
import { pct, pnl, tone } from "./order-format";

const BacktestChart = dynamic(
  () => import("./BacktestChart").then((m) => m.BacktestChart),
  { ssr: false, loading: () => <div className="h-72" /> },
);

const RESULT: Record<DtBacktestTrade["result"], { label: string; tone: string }> = {
  tp: { label: "TP hit", tone: "tone-green" },
  sl: { label: "SL hit", tone: "tone-red" },
  sold: { label: "Claude sold", tone: "tone-amber" },
  open: { label: "Still held", tone: "tone-violet" },
};
const FILTERS = {
  all: "All",
  win: "Profit",
  loss: "Loss",
  sold: "Claude sold",
  open: "Still held",
} as const;
type Filter = keyof typeof FILTERS;
const PAGE = 25;

const D = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const date = (iso: string) => D.format(new Date(iso));
/** With the year, as a run covers more than one; Vietnam time like the other tabs. */
const T = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});
const time = (iso: string) => T.format(new Date(iso));

function Card({
  label,
  value,
  toneOf,
  children,
}: {
  label: string;
  value: ReactNode;
  toneOf?: number;
  children: ReactNode;
}) {
  return (
    <div className="card p-4">
      <p className="text-[13px] font-medium text-fg-muted">{label}</p>
      <p
        className={cx(
          "mt-2 text-2xl font-semibold leading-none tracking-tight tabular-nums",
          toneOf !== undefined && tone(toneOf),
        )}
      >
        {value}
      </p>
      <p className="mt-2 text-xs text-fg-muted">{children}</p>
    </div>
  );
}

const HEAD =
  "bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle";
const ROW = "[&>*]:whitespace-nowrap [&>*]:px-3 [&>*]:py-2";

function Periods({ rows }: { rows: DtBacktestSegment[] }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className={HEAD}>
          <tr className={cx(ROW, "text-right")}>
            <th className="text-left">Period</th>
            <th>Buys</th>
            <th title="Sold with a profit, of those sold">Won</th>
            <th title="Sold trades and what was still held at the end, of the budget">
              Claude
            </th>
            <th title="The whole budget bought at the start and held to the end">
              Buy and hold
            </th>
            <th title="The most the account was down from its best moment">
              Deepest fall
            </th>
            <th title="The same orders placed at random hours, 500 times: how many of those Claude did better than">
              Beat random
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line tabular-nums">
          {rows.map((s) => (
            <tr key={s.from} className={cx(ROW, "text-right")}>
              <td className="text-left">
                {date(s.from)} – {date(s.to)}
              </td>
              <td>{s.buys}</td>
              <td>
                {s.wins}/{s.closed}
              </td>
              <td className={cx("font-medium", tone(s.totalPct))}>
                {pct(s.totalPct)}
              </td>
              <td className={tone(s.holdPct)}>{pct(s.holdPct)}</td>
              <td>−{s.drawdownPct.toFixed(2)}%</td>
              <td>{s.beatRandomPct}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TradeRow({ t }: { t: DtBacktestTrade }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid w-full grid-cols-[2rem_1fr_auto] items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left text-sm tabular-nums hover:bg-subtle sm:grid-cols-[2.5rem_13rem_13rem_7rem_1fr_auto]"
      >
        <span className="text-xs text-fg-subtle">{t.n}</span>
        <span>
          {formatPx(t.buyPrice)}{" "}
          <span className="text-xs text-fg-muted">{time(t.boughtAt)}</span>
        </span>
        <span className="col-start-2 sm:col-start-auto">
          {t.sellPrice === null ? (
            <span className="text-xs text-fg-muted">
              TP {formatPx(t.tp)} not reached
            </span>
          ) : (
            <>
              → {formatPx(t.sellPrice)}{" "}
              <span className="text-xs text-fg-muted">
                {time(t.soldAt!)}
              </span>
            </>
          )}
        </span>
        <span className="col-start-2 sm:col-start-auto">
          <Chip map={RESULT} k={t.result} />
        </span>
        <span className="col-start-2 text-xs text-fg-muted sm:col-start-auto">
          {usdt(t.sizeUsdt)} · dipped {t.dipPct.toFixed(1)}%
        </span>
        <span
          className={cx(
            "col-start-3 row-start-1 text-right font-medium sm:col-start-auto sm:row-start-auto",
            tone(t.pnlUsdt),
          )}
        >
          {pnl(t.pnlUsdt)}
        </span>
      </button>
      {open && (
        <div className="space-y-2 bg-subtle px-3 py-2.5 text-[13px] text-fg-secondary sm:pl-[4rem]">
          <p>
            <span className="font-medium text-fg">Why it bought: </span>
            {t.reason}
          </p>
          {t.exitReason && (
            <p>
              <span className="font-medium text-fg">Why it sold: </span>
              {t.exitReason}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function Trades({ trades }: { trades: DtBacktestTrade[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState(PAGE);
  const hit = trades.filter((t) =>
    filter === "all"
      ? true
      : filter === "win"
        ? t.result !== "open" && t.pnlUsdt > 0
        : filter === "loss"
          ? t.result !== "open" && t.pnlUsdt <= 0
          : t.result === filter,
  );
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">
          Trades{" "}
          <span className="font-normal text-fg-muted">
            · click one for Claude&apos;s reason
          </span>
        </h2>
        <div
          className="inline-flex flex-wrap rounded-lg border border-line bg-surface p-0.5"
          role="group"
          aria-label="Which trades"
        >
          {(Object.keys(FILTERS) as Filter[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => {
                setFilter(k);
                setShown(PAGE);
              }}
              className={cx(
                "rounded-md px-2.5 py-1 text-xs",
                filter === k
                  ? "bg-accent-soft font-medium text-accent-text"
                  : "text-fg-muted hover:text-fg",
              )}
            >
              {FILTERS[k]}
            </button>
          ))}
        </div>
      </div>
      {hit.length ? (
        <ul className="card divide-y divide-line overflow-hidden">
          {hit.slice(0, shown).map((t) => (
            <TradeRow key={t.n} t={t} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-fg-muted">No such trade.</p>
      )}
      {hit.length > shown && (
        <Button size="sm" onClick={() => setShown(shown + PAGE)}>
          Show more ({hit.length - shown} left)
        </Button>
      )}
    </section>
  );
}

function Method({ r }: { r: DtBacktestReport }) {
  const s = r.summary;
  const days = Math.round(
    (Date.parse(r.segments[0].to) - Date.parse(r.segments[0].from)) /
      86_400_000,
  );
  return (
    <section className="card space-y-2 p-4 text-[13px] text-fg-secondary">
      <h2 className="text-sm font-semibold text-fg">How to read this</h2>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          Claude ({r.model}) decided {s.looks} times on old{" "}
          {coin(r.symbol)} candles with the same instructions and limits as
          when it trades on its own. No order was sent anywhere.
        </li>
        <li>
          Each period of {days} days starts again with {usdt(s.budgetUsdt)}. The
          chart adds the periods up, for Claude and for holding alike. What
          Claude still held at the end of a period counts at the price then.
        </li>
        <li>
          The coin&apos;s name, dates and price level were hidden, so it could not
          simply remember what came next.
          {s.guesses && (
            <>
              {" "}
              Asked outright, it named the coin on {s.guesses.coin} of{" "}
              {s.guesses.asked} charts and the month on {s.guesses.period}.
            </>
          )}
        </li>
        <li>
          Beat random: the same orders placed at random hours, {s.random.runs}{" "}
          times. Half of those ended under {pnl(s.random.median)}, 9 of 10
          between {pnl(s.random.low)} and {pnl(s.random.high)}. About 50% means
          its timing added nothing; over 95% is hard to call luck.
        </li>
        <li>
          Fees of 0.1% a side are taken. A buy fills only when the price went
          through it. Prices come from Binance 1-hour candles.
        </li>
        <li>
          Not the same as live: one regular look a day in place of three (plus
          the looks when an order fills or the price jumps), and no owner
          ratings or notebook to learn from.
        </li>
        {s.expectedLow.tests > 0 && (
          <li>
            The low it expected to hold 8 times of 10 held{" "}
            {s.expectedLow.held} of {s.expectedLow.tests} times (
            {Math.round((100 * s.expectedLow.held) / s.expectedLow.tests)}%).
          </li>
        )}
      </ul>
    </section>
  );
}

function Report({ r }: { r: DtBacktestReport }) {
  const s = r.summary;
  const n = r.segments.length;
  const up = r.segments.filter((x) => x.totalPct > 0).length;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Total P&L" value={pnl(s.totalUsdt)} toneOf={s.totalUsdt}>
          {pnl(s.realisedUsdt)} sold, {pnl(s.openUsdt)} still held at the ends ·
          holding {coin(r.symbol)}: {pnl(s.holdUsdt)}
        </Card>
        <Card
          label="Trades"
          value={
            s.closed ? `${Math.round((100 * s.wins) / s.closed)}% won` : "—"
          }
        >
          {s.buys} buys, {s.closed} sold · {s.tp} at TP, {s.sold} by Claude
          {s.sl > 0 && `, ${s.sl} at SL`}
          {s.avgWinUsdt !== null &&
            s.avgLossUsdt !== null &&
            ` · average ${pnl(s.avgWinUsdt)} / ${pnl(s.avgLossUsdt)}`}
        </Card>
        <Card label="Deepest fall" value={`−${usdt(s.drawdownUsdt)}`}>
          on a {usdt(s.budgetUsdt)} budget · {up} of {n} periods ended up ·{" "}
          {Math.round(s.investedPct)}% of the money in coins on average
        </Card>
        <Card label="Beat random buying" value={`${s.random.beatPct}%`}>
          of {s.random.runs} random tries with the same orders · 50% = its timing
          adds nothing
        </Card>
      </div>

      <section className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">
          Profit, {usdt(s.budgetUsdt)} at the start of each period
        </h2>
        <BacktestChart curve={r.curve} />
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Period by period</h2>
        <Periods rows={r.segments} />
        {s.unseen.buys > 0 && (
          <p className="text-xs text-fg-muted">
            Since {date(s.unseen.from)}, after Claude&apos;s training ended (nothing
            it could have read about): {s.unseen.buys} buys,{" "}
            <span className={tone(s.unseen.totalUsdt)}>
              {pnl(s.unseen.totalUsdt)}
            </span>
            .
          </p>
        )}
      </section>

      <Method r={r} />
      <Trades trades={r.trades} />
    </div>
  );
}

/** Backtest: dry runs of Claude on the past, sent by the agent; nothing here places an order. */
export function BacktestTab() {
  const list = useDtBacktests();
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked ?? list.data?.[0]?.id ?? null;
  const q = useDtBacktest(id);
  if (list.isLoading) return <Loading />;
  if (list.error)
    return <Alert>Could not load this: {errorMessage(list.error)}</Alert>;
  if (!id)
    return (
      <EmptyState
        icon="chart"
        title="No backtest yet"
        description="A dry run of Claude on old candles, made by studio-hq, shows here."
      />
    );
  const item = list.data!.find((x) => x.id === id)!;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 flex-wrap items-center gap-2 text-sm font-semibold">
          {coin(item.symbol)} · {date(item.from)} – {date(item.to)}
          <span className="chip tone-gray">Dry run, no real orders</span>
        </h2>
        {list.data!.length > 1 && (
          <Select
            aria-label="Backtest"
            value={id}
            onChange={(e) => setPicked(e.target.value)}
          >
            {list.data!.map((x) => (
              <option key={x.id} value={x.id}>
                {coin(x.symbol)} {date(x.from)} – {date(x.to)} ({x.id})
              </option>
            ))}
          </Select>
        )}
      </div>
      {q.error ? (
        <Alert>Could not load this: {errorMessage(q.error)}</Alert>
      ) : q.data ? (
        <Report key={q.data.id} r={q.data} />
      ) : (
        <Loading />
      )}
    </div>
  );
}
