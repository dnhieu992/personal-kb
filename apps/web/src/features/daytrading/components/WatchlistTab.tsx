import { DtSymbol, type DtWatchlistItem } from '@pkb/contracts';
import { useState } from 'react';
import { errorMessage } from '@/shared/http';
import { EmptyState } from '@/shared/ui/kit';
import { Button, Input } from '@/shared/ui/primitives';
import { toast } from '@/shared/ui/toast';
import { dtApi, useDtMutation } from '../api';

const SUGGESTED = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'LINKUSDT'];

export function WatchlistTab({ items }: { items: DtWatchlistItem[] }) {
  const [symbol, setSymbol] = useState('');
  const add = useDtMutation(dtApi.addSymbol);
  const toggle = useDtMutation(dtApi.toggleSymbol);
  const remove = useDtMutation(dtApi.removeSymbol);
  const onError = (e: unknown) => toast(errorMessage(e), 'error');

  const submit = (raw: string) => {
    const s = raw.includes('USDT') ? raw : `${raw}USDT`;
    const parsed = DtSymbol.safeParse(s);
    if (!parsed.success) return toast('Use a Binance spot USDT pair, e.g. ETHUSDT or ETH.', 'error');
    add.mutate(parsed.data, { onSuccess: () => setSymbol(''), onError });
  };
  const have = new Set(items.map((i) => i.symbol));

  return (
    <div className="space-y-4">
      <form
        className="card flex flex-wrap items-end gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(symbol.trim().toUpperCase());
        }}
      >
        <div className="min-w-[200px] flex-1">
          <label className="label" htmlFor="sym">
            Binance spot pair
          </label>
          <Input id="sym" placeholder="ETHUSDT" value={symbol} onChange={(e) => setSymbol(e.target.value)} />
        </div>
        <Button variant="primary" disabled={add.isPending}>
          Add
        </Button>
        <div className="flex w-full flex-wrap gap-1.5">
          {SUGGESTED.filter((s) => !have.has(s)).map((s) => (
            <button key={s} type="button" className="chip tone-gray hover:opacity-80" onClick={() => submit(s)}>
              + {s.replace(/USDT$/, '')}
            </button>
          ))}
        </div>
      </form>
      {items.length === 0 ? (
        <EmptyState icon="list" title="The watchlist is empty" description="Add the coins the daily analysis should cover. A coin is checked against Binance when you add it." />
      ) : (
        <div className="card divide-y divide-line">
          {items.map((i) => (
            <div key={i.symbol} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="w-28 font-semibold">{i.symbol}</span>
              <label className="flex items-center gap-2 text-[13px] text-fg-muted">
                <input type="checkbox" checked={i.enabled} onChange={(e) => toggle.mutate({ symbol: i.symbol, enabled: e.target.checked }, { onError })} />
                Included
              </label>
              <span className="ml-auto text-xs text-fg-subtle">added {i.addedAt.slice(0, 10)}</span>
              <Button size="sm" variant="danger" onClick={() => remove.mutate(i.symbol, { onError })} disabled={remove.isPending}>
                Remove
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
