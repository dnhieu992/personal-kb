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
 * sends what it saw with its run; nothing is worked out here. Labels stay English, the analysis sentences are Vietnamese. A run from before the scan was sent shows its note only.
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

/** The day's verdict as a title and one or two plain sentences, in Vietnamese (analysis content; labels stay English). */
function verdict(scan: DtRunScan): { title: string; text: string } {
  const { gate: g, rules: r, slots, breakouts } = scan;
  const of = (state: DtRunScan["breakouts"][number]["state"]) =>
    breakouts.filter((b) => b.state === state).map((b) => b.symbol);
  const avg = `đường trung bình ${g.maDays ?? r.gateMa ?? ""} ngày`;
  const day = swingDay(scan);
  if (day === "gate_shut")
    return {
      title: "Đứng ngoài: hôm nay không mở lệnh mua mới",
      text:
        g.ma === null || g.gapPct === null
          ? `Chưa đủ dữ liệu để tính ${avg} của BTC, nên cổng thị trường vẫn đóng.`
          : `BTC đóng cửa ở ${formatPx(g.close)}, thấp hơn ${avg} (${formatPx(g.ma)}) ${Math.abs(g.gapPct).toFixed(1)}%. Luật chỉ mua khi BTC đóng cửa trên đường này. Các setup đang chạy vẫn giữ nguyên stop, target và luật thoát.`,
    };
  const above =
    g.gapPct === null
      ? "Cổng thị trường mở"
      : `BTC cao hơn ${avg} ${Math.abs(g.gapPct).toFixed(1)}%, nên được phép mua`;
  const running = of("running");
  const again = running.length
    ? ` ${names(running)} lại breakout, nhưng setup của ${running.length > 1 ? "các coin này" : "coin này"} đang chạy rồi.`
    : "";
  if (day === "no_breakout")
    return {
      title: "Hôm nay không có setup",
      text: `${above}, nhưng không coin nào ${running.length ? "khác " : ""}đóng cửa trên đỉnh ${r.breakout} ngày.${again}`,
    };
  if (day === "no_room")
    return {
      title: `Hết chỗ: đang chạy ${slots.used}/${slots.max ?? "∞"} setup`,
      text: `${names(of("no_slot"))} đã breakout, nhưng luật chỉ theo tối đa ${slots.max} setup cùng lúc.${again}`,
    };
  const sent = of("sent");
  const left = of("no_slot");
  return {
    title: `${sent.length} setup mới hôm nay: ${names(sent)}`,
    text: `${above}. Mỗi setup là một lệnh mua limit ở giá đóng cửa hôm qua, chờ khớp tối đa ${r.fillDays} ngày; nhận xét của Claude nằm trên từng dòng.${left.length ? ` Không còn chỗ cho ${names(left)}.` : ""}${again}`,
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

/** The rules as numbered steps, with the numbers the agent actually runs (titles English, the explanation Vietnamese). */
export function swingSteps(
  r: DtSwingRules,
  z: DtSwingSizing,
): { title: string; text: string }[] {
  const steps = [
    {
      title: "Market gate",
      text:
        r.gateMa === null
          ? "Không có cổng: breakout nào cũng có thể mua, bất kể thị trường."
          : `Chỉ mở lệnh mua mới khi giá đóng cửa ngày của BTC nằm trên đường trung bình ${r.gateMa} ngày. Dưới đó: đứng ngoài.`,
    },
    {
      title: "Signal",
      text: `Nến ngày của một coin đóng cửa trên đỉnh cao nhất của ${r.breakout} ngày trước đó.`,
    },
    {
      title: "Buy",
      text: `Đặt lệnh mua limit ở giá đóng cửa đó. Không khớp trong ${r.fillDays} ngày thì huỷ.`,
    },
    {
      title: "Stop and target",
      text: `Stop đặt dưới giá mua ${r.stopAtr} × ATR ngày, ngoài biên độ dao động thường ngày.${r.tpR === null ? " Không có target cố định." : ` Target cách giá mua ${r.tpR} lần khoảng đó (${r.tpR}R).`}`,
    },
  ];
  if (r.trailLow !== null)
    steps.push({
      title: "Early exit",
      text: `Bán khi một nến ngày đóng cửa dưới đáy thấp nhất của ${r.trailLow} ngày trước đó. Lệnh này không đặt trên sàn: đóng tay khi ghi chú buổi sáng báo.`,
    });
  if (r.maxHoldDays !== null)
    steps.push({
      title: "Longest hold",
      text: `Bán sau ${r.maxHoldDays} ngày, bất kể giá.`,
    });
  steps.push({
    title: "Size",
    text: `Mỗi lần dính stop mất ${z.riskPct}% vốn giao dịch (stop rộng thì vị thế nhỏ, tối đa ${z.maxPosPct}% vốn vào một coin)${z.maxPositions === null ? "." : `; tối đa ${z.maxPositions} setup cùng lúc.`}`,
  });
  return steps;
}

/** One line always in view; the steps open under it. */
function Rules({ rules, sizing }: { rules: DtSwingRules; sizing: DtSwingSizing }) {
  const line = [
    `mua khi breakout đỉnh ${rules.breakout} ngày`,
    rules.gateMa !== null && `chỉ khi BTC trên đường trung bình ${rules.gateMa} ngày`,
    `stop ${rules.stopAtr} × ATR`,
    rules.tpR !== null && `target ${rules.tpR}R`,
    rules.trailLow !== null && `thoát khi thủng đáy ${rules.trailLow} ngày`,
    `rủi ro ${sizing.riskPct}% vốn mỗi lệnh`,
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
            Code đặt mọi mức giá. Claude chỉ xem xét từng setup theo tin tức và
            bối cảnh (Take, Caution hoặc Skip) và không bao giờ đổi giá.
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
      Lần chạy gần nhất lúc {vnTime(run.createdAt)} ({ago(run.createdAt)}):
      sáng nay agent chưa quét, nên thông tin này có thể đã cũ.
    </p>
  );
  const scan = run.scan;
  if (!scan)
    return (
      <section className="card" aria-label="Latest run">
        <div className="px-4 py-3">
          <p className="eyebrow">Latest run · {vnTime(run.createdAt)}</p>
          <p className="mt-1 text-sm text-fg-muted">
            Lần chạy này không kèm dữ liệu quét. Lần chạy sáng mai sẽ hiện cổng
            thị trường, các breakout trong ngày và luật ở đây.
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
              Cần đóng tay: luật thoát đã bán{" "}
              {scan.toClose.length > 1 ? "các lệnh này" : "lệnh này"} trên giấy,
              nhưng lệnh thật của bạn vẫn mở
            </p>
            <ul className="mt-1 space-y-0.5 tabular-nums">
              {scan.toClose.map((c) => (
                <li key={c.symbol}>
                  <span className="font-medium">{coin(c.symbol)}</span>: luật
                  thoát ở {formatPx(c.exitPrice)} · lệnh mua {usdt(c.sizeUsdt)}{" "}
                  của bạn ở giá {formatPx(c.boughtAt)}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-fg-muted">
              Agent không bao giờ tự bán: hãy đóng trong tab Order history.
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
