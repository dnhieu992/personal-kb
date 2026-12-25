import type { DtFallFacts } from "@pkb/contracts";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Alert, Loading } from "@/shared/ui/kit";
import { cx } from "@/shared/ui/primitives";
import { coin, formatPx, useDtCandles, useDtCoinFacts } from "../api";
import { Stat } from "./Stat";

const down = (v: number | null | undefined) =>
  v == null ? "—" : `−${v.toFixed(1)}%`;

/** A level of all coins together, with this coin's own under it. */
function Level({
  all,
  own,
  name,
  ownNote,
}: {
  all: string;
  own?: string;
  name: string;
  ownNote?: string;
}) {
  return (
    <td className="text-right">
      <span className="block font-medium">{all}</span>
      <span className="block text-2xs text-fg-subtle" title={ownNote}>
        {own === undefined ? "\u00a0" : `${name} ${own}`}
      </span>
    </td>
  );
}

/**
 * How a coin has moved, measured on its daily candles since it was listed: how much further it went after falling
 * 10 to 50% below its 30-day high, whether it bounced first, how long it took to come back, its daily range and its
 * link with BTC. The main numbers are of all coins of the list: one coin's own past did not predict better.
 */
export function CoinProfileDialog({
  symbol,
  onClose,
}: {
  symbol: string;
  onClose: () => void;
}) {
  const q = useDtCoinFacts();
  const candles = useDtCandles(symbol, "1d").data;
  const name = coin(symbol);
  const own = q.data?.coins.find((c) => c.symbol === symbol);
  const group = q.data?.group;

  const last30 = candles?.slice(-30) ?? [];
  const price = last30.length ? last30[last30.length - 1][4] : null;
  const high = last30.length ? Math.max(...last30.map((c) => c[2])) : null;
  const fallen = price && high ? (1 - price / high) * 100 : null;
  /** the deepest measured drop the coin is past now */
  const here: DtFallFacts | undefined =
    fallen == null
      ? undefined
      : group?.falls.filter((f) => f.drop <= fallen).at(-1);
  const check = group?.checks.find((c) => c.drop === (here?.drop ?? 20));
  /** an estimate: four digits are plenty */
  const at = (v: number | null) =>
    price == null || v == null
      ? "—"
      : formatPx(Number((price * (1 - v / 100)).toPrecision(4)));

  return (
    <Dialog open onClose={onClose} wide>
      <div className="space-y-4 p-5">
        <div className="pr-8">
          <h2 className="text-base font-semibold">{name} · how it moves</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Measured on daily candles
            {own ? ` since ${own.firstDay} (${own.days} days)` : ""}, once a
            week. It says what happened before, not what will.
          </p>
        </div>

        {q.isLoading ? (
          <Loading />
        ) : q.error ? (
          <Alert>Could not load the profile: {errorMessage(q.error)}</Alert>
        ) : !group || !own ? (
          <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-sm text-fg-muted">
            {name} is not measured yet: it takes a minute or two after a coin is
            added. Coins that Binance does not list have no profile.
          </p>
        ) : (
          <>
            {fallen != null && (
              <section className="rounded-lg bg-subtle px-3 py-2.5">
                <p className="text-sm">
                  Now {formatPx(price)},{" "}
                  <strong>{Math.max(0, fallen).toFixed(1)}%</strong> below its
                  30-day high ({formatPx(high)}).
                  {!here &&
                    " It has not fallen 10% yet, so none of the rows below applies."}
                </p>
                {here && (
                  <dl className="mt-2 grid grid-cols-3 gap-3">
                    <Stat label="Usual low in 30 days">
                      {at(here.mid)}
                    </Stat>
                    <Stat label="Bad case (1 in 5 lower)">
                      {at(here.bad)}
                    </Stat>
                    <Stat label="Very bad (1 in 20)">{at(here.veryBad)}</Stat>
                  </dl>
                )}
              </section>
            )}

            <section className="space-y-2">
              <p className="text-xs font-medium text-fg-muted">
                After the price closed this far below its 30-day high, how much
                further it fell in the next 30 days
              </p>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-sm tabular-nums">
                  <thead className="bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
                    <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2">
                      <th className="text-left">Fallen</th>
                      <th
                        className="text-right"
                        title="Separate falls behind the numbers, at least 30 days apart"
                      >
                        Falls
                      </th>
                      <th className="text-right">Half the time</th>
                      <th
                        className="text-right"
                        title="8 falls of 10 stopped above it"
                      >
                        Bad case
                      </th>
                      <th
                        className="text-right"
                        title="19 falls of 20 stopped above it; all coins only, one coin has too few falls"
                      >
                        Very bad
                      </th>
                      <th
                        className="text-right"
                        title="Went up 10% before going down 10% more, and the usual days it took"
                      >
                        +10% first
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {group.falls.map((f) => {
                      const o = own.falls.find((x) => x.drop === f.drop);
                      const few =
                        o?.bad == null
                          ? "Too few falls of this coin alone"
                          : undefined;
                      const up = (x: DtFallFacts | undefined) =>
                        x?.bounced == null
                          ? "—"
                          : `${x.bounced}%${x.bounceDays == null ? "" : ` · ${x.bounceDays}d`}`;
                      return (
                        <tr
                          key={f.drop}
                          className={cx(
                            "[&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2",
                            f === here && "bg-accent-soft",
                          )}
                        >
                          <td className="font-medium">
                            {f.drop}% or more
                            {f === here && (
                              <span className="block text-2xs font-normal text-accent-text">
                                {name} is here
                              </span>
                            )}
                          </td>
                          <Level
                            all={String(f.episodes)}
                            own={String(o?.episodes ?? 0)}
                            name={name}
                          />
                          <Level
                            all={down(f.mid)}
                            own={down(o?.mid)}
                            name={name}
                            ownNote={few}
                          />
                          <Level
                            all={down(f.bad)}
                            own={down(o?.bad)}
                            name={name}
                            ownNote={few}
                          />
                          <Level all={down(f.veryBad)} name={name} />
                          <Level
                            all={up(f)}
                            own={up(o)}
                            name={name}
                            ownNote={few}
                          />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-fg-subtle">
                Large numbers: all {group.coins} coins of the list. Small:{" "}
                {name} alone, which did not predict better in our test.
                {check?.held != null &&
                  ` Tried on ${check.tests} past falls of ${check.drop}% or more, the bad case held ${check.held}% of the time (80% expected); in a crash of the whole market it breaks more often.`}
              </p>
            </section>

            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-subtle px-3 py-2.5 sm:grid-cols-4">
              <Stat label="Falls of 30%+ recovered">
                <span title="Back at the 30-day high they fell from">
                  {own.recovery.back} / {own.recovery.falls}
                </span>
              </Stat>
              <Stat label="Usual time back">
                <span title="Median days of the falls that did recover">
                  {own.recovery.medianDays == null
                    ? "—"
                    : `${own.recovery.medianDays} days`}
                </span>
              </Stat>
              <Stat label="Daily range">
                <span title="High against low, last 180 days: the usual day, and what only 1 day in 20 passes">
                  {own.range.usual}% · rare {own.range.abnormal}%
                </span>
              </Stat>
              <Stat label="When BTC moves 1%">
                <span
                  title={
                    own.btc
                      ? `Last 365 days; moves with BTC ${own.btc.correlation} (1 = always)`
                      : undefined
                  }
                >
                  {own.btc ? `${own.btc.beta}%` : "—"}
                </span>
              </Stat>
            </dl>
          </>
        )}
      </div>
    </Dialog>
  );
}
