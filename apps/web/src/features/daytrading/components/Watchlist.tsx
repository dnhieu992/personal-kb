import { DtSymbol, type DtWatchlistItem } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Button, Input } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { dtApi, useDtMutation } from "../api";

const SUGGESTED = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "XRPUSDT",
  "LINKUSDT",
];
const onError = (e: unknown) => toast(errorMessage(e), "error");

/** The coins the agent plans for every day. */
export function Watchlist({ items }: { items: DtWatchlistItem[] }) {
  const [symbol, setSymbol] = useState("");
  const add = useDtMutation(dtApi.addSymbol);
  const toggle = useDtMutation(dtApi.toggleSymbol);
  const remove = useDtMutation(dtApi.removeSymbol);

  const submit = (raw: string) => {
    const s = raw.endsWith("USDT") ? raw : `${raw}USDT`;
    const parsed = DtSymbol.safeParse(s);
    if (!parsed.success)
      return toast(
        "Use a Binance spot USDT pair, e.g. ETHUSDT or ETH.",
        "error",
      );
    add.mutate(parsed.data, { onSuccess: () => setSymbol(""), onError });
  };
  const have = new Set(items.map((i) => i.symbol));
  const suggested = SUGGESTED.filter((s) => !have.has(s));

  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit(symbol.trim().toUpperCase());
        }}
      >
        <Input
          placeholder="ETH or ETHUSDT"
          value={symbol}
          onChange={(e) => setSymbol(e.target.value)}
          aria-label="Coin to add"
          className="flex-1"
        />
        <Button variant="primary" disabled={!symbol.trim() || add.isPending}>
          Add
        </Button>
      </form>
      {suggested.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {suggested.map((s) => (
            <button
              key={s}
              type="button"
              className="chip tone-gray hover:opacity-80"
              onClick={() => submit(s)}
            >
              + {s.replace(/USDT$/, "")}
            </button>
          ))}
        </div>
      )}
      {items.length > 0 && (
        <div className="divide-y divide-line rounded-lg border border-line">
          {items.map((i) => (
            <div
              key={i.symbol}
              className="flex items-center gap-3 px-4 py-2 text-sm"
            >
              <label className="flex flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  checked={i.enabled}
                  onChange={(e) =>
                    toggle.mutate(
                      { symbol: i.symbol, enabled: e.target.checked },
                      { onError },
                    )
                  }
                />
                <span className="font-medium">
                  {i.symbol.replace(/USDT$/, "")}
                </span>
                {!i.enabled && (
                  <span className="text-xs text-fg-subtle">paused</span>
                )}
              </label>
              <Button
                size="sm"
                variant="danger"
                onClick={() => remove.mutate(i.symbol, { onError })}
                disabled={remove.isPending}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
