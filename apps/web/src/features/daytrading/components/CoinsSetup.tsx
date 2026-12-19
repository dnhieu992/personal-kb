import type { DtSizeRow, DtSizeSetup, DtWatchItem } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Dialog } from "@/shared/ui/dialog";
import { Icon } from "@/shared/ui/icons";
import { Alert, Loading } from "@/shared/ui/kit";
import { Button, cx, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { coin, dtApi, useDtMutation, useDtSetup, useDtWatchlist } from "../api";
import {
  fromDraft,
  LEVELS,
  onError,
  RowInputs,
  Section,
  toDraft,
  type Draft,
} from "./setup-parts";
import { RISK } from "./SignalDialogs";

/**
 * Setup → Coins: every watchlist coin on one row (analysed every morning or not, the order sizes it uses) with a
 * Settings button. A coin with its own size row uses it whole; otherwise it falls back to the global row.
 */

interface Row {
  symbol: string;
  watch: DtWatchItem | null;
  own: DtSizeRow | null;
}

const sizes = (r: DtSizeRow) =>
  LEVELS.map((k) => r[k].toLocaleString("en-US")).join(" · ");

function Switch({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        on ? "bg-accent" : "bg-line-strong",
      )}
    >
      <span
        className={cx(
          "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
          on ? "translate-x-[18px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

function CoinDialog({
  row,
  setup,
  onClose,
}: {
  row: Row;
  setup: DtSizeSetup;
  onClose: () => void;
}) {
  const [analysed, setAnalysed] = useState(row.watch?.enabled ?? false);
  const [own, setOwn] = useState(row.own !== null);
  const [d, setD] = useState<Draft>(toDraft(row.own ?? setup.global.row));
  const [sure, setSure] = useState(false);
  const parsed = fromDraft(d);
  const save = useDtMutation(async () => {
    if (row.watch && row.watch.enabled !== analysed)
      await dtApi.watchSet({ symbol: row.symbol, enabled: analysed });
    if (!row.watch && analysed) await dtApi.watchAdd(row.symbol);
    if (own && parsed) await dtApi.putCoin({ symbol: row.symbol, row: parsed });
    if (!own && row.own) await dtApi.removeCoin(row.symbol);
  });
  const remove = useDtMutation(async () => {
    if (row.watch) await dtApi.watchRemove(row.symbol);
    if (row.own) await dtApi.removeCoin(row.symbol);
  });
  const busy = save.isPending || remove.isPending;

  return (
    <Dialog open onClose={onClose}>
      <div className="space-y-5 p-5">
        <h2 className="pr-8 text-base font-semibold">
          {coin(row.symbol)} · settings
        </h2>

        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-sm font-medium">
              Analyse every morning
            </span>
            <span className="block text-xs text-fg-muted">
              The Day Trader agent makes a setup for this coin each day.
            </span>
          </span>
          <Switch
            on={analysed}
            onChange={setAnalysed}
            label={`Analyse ${coin(row.symbol)}`}
          />
        </label>

        <div className="space-y-2">
          <p className="text-sm font-medium">
            Order size (USDT per order, by risk level)
          </p>
          <div className="flex flex-col gap-1.5 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                checked={!own}
                onChange={() => setOwn(false)}
              />
              Use the global sizes{" "}
              <span className="tabular-nums text-fg-muted">
                ({sizes(setup.global.row)})
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" checked={own} onChange={() => setOwn(true)} />
              Own sizes for {coin(row.symbol)}
            </label>
          </div>
          {own && (
            <div className="grid grid-cols-4 gap-2 pt-1">
              {LEVELS.map((k) => (
                <span
                  key={k}
                  className="text-right text-2xs font-semibold uppercase tracking-wider text-fg-subtle"
                >
                  {RISK[k].label}
                </span>
              ))}
              <RowInputs draft={d} onChange={setD} label={coin(row.symbol)} />
            </div>
          )}
          <p className="text-xs text-fg-muted">
            0 turns that risk level off for this coin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button
            variant="ghost"
            disabled={busy}
            className={cx(sure && "text-danger-text")}
            onBlur={() => setSure(false)}
            onClick={() =>
              sure
                ? remove.mutate(undefined, {
                    onSuccess: () => (
                      toast(`${coin(row.symbol)} removed`),
                      onClose()
                    ),
                    onError,
                  })
                : setSure(true)
            }
          >
            <Icon name="trash" /> {sure ? "Remove? Click again" : "Remove coin"}
          </Button>
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy || (own && !parsed)}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => (toast("Saved"), onClose()),
                onError,
              })
            }
          >
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function Coins() {
  const wq = useDtWatchlist();
  const sq = useDtSetup();
  const add = useDtMutation(dtApi.watchAdd);
  const set = useDtMutation(dtApi.watchSet);
  const [sym, setSym] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const coinIn = sym.trim().toUpperCase().replace(/USDT$/, "");

  if (wq.isLoading || sq.isLoading) return <Loading />;
  if (!wq.data || !sq.data)
    return (
      <Alert>
        Could not load the coins: {errorMessage(wq.error ?? sq.error)}
      </Alert>
    );
  const setup = sq.data;
  const symbols = [
    ...new Set([
      ...wq.data.map((w) => w.symbol),
      ...setup.coins.map((c) => c.symbol),
    ]),
  ].sort();
  const rows: Row[] = symbols.map((symbol) => ({
    symbol,
    watch: wq.data.find((w) => w.symbol === symbol) ?? null,
    own: setup.coins.find((c) => c.symbol === symbol)?.row ?? null,
  }));
  const current = rows.find((r) => r.symbol === open);

  return (
    <Section
      title="Coins"
      hint="The watchlist the Day Trader agent analyses every morning, and the order sizes each coin uses: its own, or the global ones."
    >
      <div className="overflow-hidden rounded-lg border border-line">
        <div className="hidden grid-cols-[minmax(4rem,1fr)_5.5rem_minmax(10rem,2fr)_auto] items-center gap-3 bg-subtle px-3 py-2 text-2xs font-semibold uppercase tracking-wider text-fg-subtle sm:grid">
          <span>Coin</span>
          <span>Analyse</span>
          <span>
            Order size · {LEVELS.map((k) => RISK[k].label).join(" / ")}
          </span>
          <span className="w-[5.5rem]" />
        </div>
        {rows.length === 0 && (
          <p className="px-3 py-4 text-sm text-fg-muted">
            No coins yet: the agent has nothing to analyse.
          </p>
        )}
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li
              key={r.symbol}
              className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(4rem,1fr)_5.5rem_minmax(10rem,2fr)_auto]"
            >
              <span className="font-semibold">
                {coin(r.symbol)}
                {!r.watch && (
                  <span className="ml-2 text-xs font-normal text-fg-muted">
                    not watched
                  </span>
                )}
              </span>
              <span className="flex items-center">
                <Switch
                  on={!!r.watch?.enabled}
                  disabled={set.isPending || add.isPending}
                  label={`Analyse ${coin(r.symbol)}`}
                  onChange={(on) =>
                    r.watch
                      ? set.mutate(
                          { symbol: r.symbol, enabled: on },
                          { onError },
                        )
                      : add.mutate(r.symbol, { onError })
                  }
                />
              </span>
              <span className="col-span-full row-start-2 flex items-center gap-2 text-sm tabular-nums sm:col-span-1 sm:row-start-auto">
                {r.own ? (
                  <>
                    <span>{sizes(r.own)}</span>
                    <span className="chip tone-blue">Own</span>
                  </>
                ) : (
                  <>
                    <span className="text-fg-muted">
                      {sizes(setup.global.row)}
                    </span>
                    <span className="chip tone-gray">Global</span>
                  </>
                )}
              </span>
              <Button
                size="sm"
                className="col-start-3 row-start-1 sm:col-start-auto sm:row-start-auto"
                onClick={() => setOpen(r.symbol)}
              >
                <Icon name="settings" /> Settings
              </Button>
            </li>
          ))}
        </ul>
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!coinIn) return;
          add.mutate(`${coinIn}USDT`, {
            onSuccess: () => (setSym(""), toast(`${coinIn} added`)),
            onError,
          });
        }}
      >
        <Input
          value={sym}
          onChange={(e) => setSym(e.target.value)}
          placeholder="Add a coin, e.g. SOL"
          aria-label="Coin to add"
          autoCapitalize="characters"
          className="w-48"
        />
        <Button disabled={!coinIn || add.isPending}>
          <Icon name="plus" /> Add
        </Button>
      </form>
      {current && (
        <CoinDialog row={current} setup={setup} onClose={() => setOpen(null)} />
      )}
    </Section>
  );
}
