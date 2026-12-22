import {
  DT_CHART_CANDLES,
  DT_CHART_INTERVALS,
  type DtCandle,
  type DtChartInterval,
} from "@pkb/contracts";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert, Loading } from "@/shared/ui/kit";
import { cx } from "@/shared/ui/primitives";
import { coin, useDtCandles } from "../api";
import {
  ChartLegend,
  createCandleChart,
  legendOf,
  type Legend,
} from "./candle-chart";

/** The timeframes as traders write them. */
const NAME: Record<DtChartInterval, string> = {
  "1d": "D1",
  "4h": "H4",
  "1h": "H1",
  "30m": "M30",
  "15m": "M15",
};

/** The candles, all in view at first; new prices are drawn in without moving what you panned or zoomed to. */
function CoinChart({
  candles,
  title,
  days,
}: {
  candles: DtCandle[];
  title: string;
  days: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const made = useRef<ReturnType<typeof createCandleChart> | null>(null);
  const fitted = useRef(false);
  const [hover, setHover] = useState<Legend | null>(null);

  useEffect(() => {
    const c = createCandleChart(box.current!, { days });
    c.onHover(setHover);
    made.current = c;
    fitted.current = false;
    return () => {
      made.current = null;
      c.chart.remove();
    };
  }, [days]);

  useEffect(() => {
    const c = made.current;
    if (!c) return;
    c.setCandles(candles);
    if (!fitted.current) c.chart.timeScale().fitContent();
    fitted.current = true;
  }, [candles, days]);

  return (
    <>
      <div ref={box} className="absolute inset-0" />
      <ChartLegend
        title={title}
        legend={hover ?? legendOf(candles[candles.length - 1])}
      />
    </>
  );
}

/** A coin's candle chart: its last 90 candles from Binance in the timeframe picked, the last one live. */
export function CoinChartDialog({
  symbol,
  onClose,
}: {
  symbol: string;
  onClose: () => void;
}) {
  const [interval, setTimeframe] = useState<DtChartInterval>("1d");
  const q = useDtCandles(symbol, interval);
  return (
    <Dialog open onClose={onClose} wide>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pr-8">
          <h2 className="text-base font-semibold">{coin(symbol)} · chart</h2>
          <div
            role="group"
            aria-label="Timeframe"
            className="inline-flex rounded-lg border border-line p-0.5"
          >
            {DT_CHART_INTERVALS.map((i) => (
              <button
                key={i}
                type="button"
                aria-pressed={i === interval}
                onClick={() => setTimeframe(i)}
                className={cx(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  i === interval
                    ? "bg-accent text-accent-fg"
                    : "text-fg-muted hover:bg-subtle hover:text-fg",
                )}
              >
                {NAME[i]}
              </button>
            ))}
          </div>
        </div>
        <div className="relative h-[60vh] max-h-[480px] min-h-[280px] w-full overflow-hidden rounded-md border border-line">
          {q.data?.length ? (
            <CoinChart
              key={`${symbol} ${interval}`}
              candles={q.data}
              title={`${symbol} · ${NAME[interval]} · Binance`}
              days={interval === "1d"}
            />
          ) : q.error ? (
            <div className="p-4">
              <Alert>Could not load the chart: {errorMessage(q.error)}</Alert>
            </div>
          ) : q.data ? (
            <p className="py-10 text-center text-sm text-fg-muted">
              Binance has no candles for this coin.
            </p>
          ) : (
            <Loading />
          )}
        </div>
        <p className="text-xs text-fg-subtle">
          Last {DT_CHART_CANDLES} candles, Vietnam time, the last one live ·
          drag to pan, scroll or pinch to zoom
        </p>
      </div>
    </Dialog>
  );
}
