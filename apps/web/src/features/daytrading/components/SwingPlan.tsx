import {
  type DtSignal,
  type DtSignalStage,
  type DtSwing,
  signalStage,
  trailLevel,
} from "@pkb/contracts";
import { cx } from "@/shared/ui/primitives";
import { formatPx, formatR, useDtPriceDays, vnTime } from "../api";

/**
 * How a signal reads on the page. A swing setup carries its plan (`swing`, from the agent's analysis): Claude's
 * review instead of a risk level, and a paper stage (waiting to fill, holding, rule exit). Any other signal keeps the
 * old reading (live until its validity is over, then its result).
 */

/** Claude's review of a swing setup. It never changes the prices; it becomes the risk level the order size follows. */
export const VERDICT: Record<
  string,
  { label: string; tone: string; hint: string }
> = {
  take: {
    label: "Take",
    tone: "tone-green",
    hint: "Claude found nothing against it in the news and the context",
  },
  caution: {
    label: "Caution",
    tone: "tone-amber",
    hint: "Claude found a reason to be careful (or did not review it): read the note first",
  },
  skip: {
    label: "Skip",
    tone: "tone-red",
    hint: "Claude advises against it; kept so the journal shows whether the review helps",
  },
};

export const STAGE: Record<
  DtSignalStage,
  { label: string; tone: string; hint: string }
> = {
  waiting: {
    label: "Waiting to fill",
    tone: "tone-sky",
    hint: "The price has not come back to the limit buy yet",
  },
  holding: {
    label: "Holding",
    tone: "tone-violet",
    hint: "Filled on paper: the stop, the target and the exit rule are being watched",
  },
  checking: {
    label: "Checking",
    tone: "tone-gray",
    hint: "The fill window is over: the agent reports within the hour",
  },
  rule_exit: {
    label: "Rule exit",
    tone: "tone-amber",
    hint: "A daily candle closed under the trail: sold at the next open",
  },
  live: {
    label: "Live",
    tone: "tone-sky",
    hint: "Still valid: not graded yet",
  },
  ended: {
    label: "Ended",
    tone: "tone-gray",
    hint: "Validity over: waiting for the agent's result",
  },
  tp: { label: "Target hit", tone: "tone-green", hint: "Sold at the target" },
  sl: { label: "Stopped out", tone: "tone-red", hint: "Sold at the stop" },
  expired: {
    label: "Expired",
    tone: "tone-amber",
    hint: "Filled, then closed at the end of its validity",
  },
  not_filled: {
    label: "Not filled",
    tone: "tone-gray",
    hint: "The price never came back to the limit buy",
  },
};

export const stageOf = (s: DtSignal, now = Date.now()) =>
  signalStage(s, !!s.swing, now);

/** "+42.9%" / "−14.3%": how far `to` is from the entry. */
export const fromEntry = (entry: number, to: number) => {
  const p = ((to - entry) / entry) * 100;
  return `${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(1)}%`;
};

/** What the paper stage adds in words: until when it waits, since when it is held, or its result. */
export function stageDetail(s: DtSignal, stage: DtSignalStage): string | null {
  if (stage === "waiting") return `until ${vnTime(s.validTo)}`;
  if (stage === "holding" && s.filledAt) return `since ${vnTime(s.filledAt)}`;
  return s.rMultiple !== null ? formatR(s.rMultiple) : null;
}

function Row({
  mark,
  done,
  title,
  children,
}: {
  mark: string;
  done?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-2.5 py-1.5 text-sm">
      <span
        className={cx(
          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-2xs font-semibold",
          done ? "tone-green" : "bg-muted text-fg-muted",
        )}
      >
        {mark}
      </span>
      <span className="min-w-0">
        <span className="font-medium">{title}.</span>{" "}
        <span className="text-fg-secondary">{children}</span>
      </span>
    </li>
  );
}

const B = ({ children }: { children: React.ReactNode }) => (
  <span className="font-medium tabular-nums text-fg">{children}</span>
);

/** The trail today, from the daily candles kept here (only for a setup being held). */
function TrailNow({ symbol, days }: { symbol: string; days: number }) {
  const q = useDtPriceDays(symbol, days);
  const level = q.data ? trailLevel(q.data, days) : null;
  if (level === null) return null;
  return (
    <>
      {" "}
      Hôm nay mức đáy đó là <B>{formatPx(level)}</B>.
    </>
  );
}

/** A swing setup step by step: why the rules gave it, then the plan with its own numbers. */
export function SwingPlan({ s, swing }: { s: DtSignal; swing: DtSwing }) {
  const { gate: g, rules: r, sizing: z, candidate: c } = swing;
  const stage = stageOf(s);
  const day = `${swing.day.slice(8, 10)}/${swing.day.slice(5, 7)}`;
  return (
    <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
      <div>
        <p className="eyebrow">Why the rules gave it</p>
        <ul className="mt-1">
          <Row mark="✓" done title="Market gate">
            {g.ma === null || g.gapPct === null ? (
              "mở."
            ) : (
              <>
                BTC đóng cửa ở <B>{formatPx(g.close)}</B>, cao hơn đường trung
                bình {g.maDays} ngày ({formatPx(g.ma)}){" "}
                {Math.abs(g.gapPct).toFixed(1)}%.
              </>
            )}
          </Row>
          <Row mark="✓" done title="Breakout">
            Nến ngày {day} đóng cửa ở <B>{formatPx(c.entry)}</B>, trên đỉnh{" "}
            {r.breakout} ngày là <B>{formatPx(c.level)}</B>.{" "}
            {c.strength >= 0 ? "Tăng" : "Giảm"}{" "}
            {Math.abs(c.strength).toFixed(1)}% trong 30 ngày.
          </Row>
          <Row mark="i" title="Size">
            <B>{c.sizePct}%</B> vốn giao dịch: stop cách{" "}
            {c.stopPct.toFixed(1)}%, nên nếu dính stop sẽ mất {z.riskPct}% vốn.
          </Row>
        </ul>
      </div>
      <div>
        <p className="eyebrow">The plan</p>
        <ol className="mt-1">
          <Row
            mark="1"
            done={stage !== "waiting" && stage !== "not_filled" && stage !== "checking"}
            title="Buy"
          >
            Limit <B>{formatPx(s.entry)}</B>,{" "}
            {s.filledAt
              ? `đã khớp lúc ${vnTime(s.filledAt)} (trên giấy).`
              : stage === "not_filled"
                ? `giá không chạm tới trước ${vnTime(s.validTo)}: đã huỷ.`
                : `chờ khớp đến ${vnTime(s.validTo)}, sau đó huỷ.`}
          </Row>
          <Row mark="2" done={stage === "sl"} title="Stop">
            <B>{formatPx(s.sl)}</B> ({fromEntry(s.entry, s.sl)}), bằng{" "}
            {r.stopAtr} × ATR ngày ({c.atrPct.toFixed(1)}%), nên một ngày dao
            động bình thường không chạm tới.
          </Row>
          <Row mark="3" done={stage === "tp"} title="Target">
            <B>{formatPx(s.tp)}</B> ({fromEntry(s.entry, s.tp)}), tỉ lệ lời:lỗ{" "}
            {s.rr.toFixed(2)} sau phí.
          </Row>
          {r.trailLow !== null && (
            <Row mark="4" done={stage === "rule_exit"} title="Early exit">
              Bán khi một nến ngày đóng cửa dưới đáy thấp nhất của{" "}
              {r.trailLow} ngày trước đó.
              {stage === "holding" && (
                <TrailNow symbol={s.symbol} days={r.trailLow} />
              )}
              {stage === "rule_exit" && s.exitPrice !== null ? (
                <>
                  {" "}
                  Đã kích hoạt: bán trên giấy ở <B>{formatPx(s.exitPrice)}</B>.
                </>
              ) : (
                " Lệnh này không đặt trên sàn: đóng tay khi ghi chú buổi sáng báo."
              )}
            </Row>
          )}
        </ol>
      </div>
    </div>
  );
}
