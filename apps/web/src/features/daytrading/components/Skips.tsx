import { DtSymbol } from "@pkb/contracts";
import { type FormEvent, useState } from "react";
import { errorMessage } from "@/shared/http";
import { Button, Input, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  coin,
  dtApi,
  useDtMutation,
  useDtSkips,
  useDtWatchlist,
  vnTime,
} from "../api";

/** Coins you looked at and left alone, with why: without them Claude only ever sees you say yes. */
export function Skips() {
  const q = useDtSkips();
  const watch = useDtWatchlist();
  const add = useDtMutation(dtApi.skipAdd);
  const remove = useDtMutation(dtApi.skipRemove);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const typed = name.trim().toUpperCase();
  const symbol = typed && !typed.endsWith("USDT") ? `${typed}USDT` : typed;
  const ok = DtSymbol.safeParse(symbol).success && !!reason.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate(
      { symbol, reason: reason.trim() },
      {
        onSuccess: () => {
          setName("");
          setReason("");
        },
        onError: (err) => toast(errorMessage(err), "error"),
      },
    );
  };
  const rows = q.data ?? [];
  return (
    <details className="card p-4">
      <summary className="cursor-pointer text-sm font-medium">
        Coins you passed on{rows.length ? ` (${rows.length})` : ""}
      </summary>
      <p className="mt-1 text-[13px] text-fg-muted">
        Looked at a coin and did not buy it? Say why: Claude also has to learn
        when you stay out.
      </p>
      <form
        onSubmit={submit}
        className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <Input
          className="sm:w-32"
          list="dt-skip-coins"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Coin"
          aria-label="Coin"
        />
        <datalist id="dt-skip-coins">
          {(watch.data ?? []).map((w) => (
            <option key={w.symbol} value={coin(w.symbol)} />
          ))}
        </datalist>
        <Textarea
          rows={1}
          maxLength={2000}
          className="flex-1"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. still falling, no support near"
          aria-label="Why not"
        />
        <Button type="submit" size="sm" disabled={!ok || add.isPending}>
          Add
        </Button>
      </form>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {rows.map((s) => (
            <li key={s.id} className="flex items-start gap-3 py-2 text-[13px]">
              <span className="w-24 shrink-0 text-xs text-fg-muted">
                {vnTime(s.at)}
              </span>
              <span className="w-14 shrink-0 font-medium">
                {coin(s.symbol)}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap">
                {s.reason}
              </span>
              <button
                type="button"
                className="text-xs text-fg-subtle hover:text-danger-text"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(s.id, {
                    onError: (err) => toast(errorMessage(err), "error"),
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
