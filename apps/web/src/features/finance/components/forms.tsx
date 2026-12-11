'use client';

import type { CoinTransaction, Portfolio, TxType } from '@pkb/contracts';
import { useEffect, useState } from 'react';
import { errorMessage } from '@/shared/http';
import { Alert } from '@/shared/ui/kit';
import { Button, cx, Input, Select, Textarea } from '@/shared/ui/primitives';
import { uploadImages } from '@/shared/upload-images';
import { financeApi, useFinanceMutation, usePortfolios } from '../api';
import { formatAmount, formatUsd, toLocalInput } from '../format';

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

export function PortfolioForm({ portfolio, onDone }: { portfolio?: Portfolio; onDone: () => void }) {
  const [name, setName] = useState(portfolio?.name ?? '');
  const [description, setDescription] = useState(portfolio?.description ?? '');
  const [capital, setCapital] = useState(portfolio?.totalCapital != null ? String(portfolio.totalCapital) : '');
  const save = useFinanceMutation(() => {
    const input = { name: name.trim(), description: description.trim() || null, totalCapital: capital.trim() ? Number(capital) : null };
    return portfolio ? financeApi.update(portfolio.id, input) : financeApi.create(input);
  });
  return (
    <form
      className="space-y-3 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined, { onSuccess: onDone });
      }}
    >
      <h2 className="text-lg font-semibold">{portfolio ? 'Edit portfolio' : 'New portfolio'}</h2>
      <Field label="Name">
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. BTC&ETH (70%)" maxLength={100} />
      </Field>
      <Field label="Total capital (USD, optional)">
        <Input type="number" min="0" step="any" value={capital} onChange={(e) => setCapital(e.target.value)} placeholder="2800" />
      </Field>
      <Field label="Description (optional)">
        <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
      <Button variant="primary" disabled={!name.trim() || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button>
    </form>
  );
}

function TypeTabs({ value, onChange }: { value: TxType; onChange: (t: TxType) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
      {(['buy', 'sell'] as const).map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => onChange(t)}
          className={cx(
            'h-8 rounded-md text-sm font-semibold capitalize transition-colors',
            value === t ? (t === 'buy' ? 'bg-success text-white' : 'bg-danger text-white') : 'text-fg-muted hover:text-fg',
          )}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

async function spotPrice(coin: string): Promise<number | null> {
  try {
    const r = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${coin.toUpperCase()}USDT`);
    const d = (await r.json()) as { price?: string };
    return d.price ? Number(d.price) : null;
  } catch {
    return null;
  }
}

/** Add (no `tx`) or edit a transaction. `held` pre-fills a sell with the whole position. */
export function TransactionForm({
  portfolioId,
  coinId: fixedCoin,
  tx,
  defaultPrice,
  held = {},
  onDone,
}: {
  portfolioId: string;
  coinId?: string;
  tx?: CoinTransaction;
  defaultPrice?: number;
  held?: Record<string, number>;
  onDone: () => void;
}) {
  const [type, setType] = useState<TxType>(tx?.type ?? 'buy');
  const [coin, setCoin] = useState(tx?.coinId ?? fixedCoin ?? '');
  const [amount, setAmount] = useState(tx ? String(tx.amount) : '');
  const [price, setPrice] = useState(tx ? String(tx.price) : defaultPrice != null ? String(defaultPrice) : '');
  const [fee, setFee] = useState(tx ? String(tx.fee) : '');
  const [date, setDate] = useState(toLocalInput(tx ? new Date(tx.transactedAt) : new Date()));
  const [note, setNote] = useState(tx?.note ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tx || type !== 'sell' || amount !== '') return;
    const h = held[coin];
    if (h && h > 0) setAmount(String(h));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, coin]);

  useEffect(() => {
    if (tx || price !== '' || !fixedCoin) return;
    spotPrice(fixedCoin).then((p) => p != null && setPrice((cur) => (cur === '' ? String(p) : cur)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = useFinanceMutation(async () => {
    const base = {
      type,
      price: num(price),
      amount: num(amount),
      fee: fee.trim() ? Number(fee) : 0,
      note: note.trim() || null,
      transactedAt: new Date(date).toISOString(),
    };
    if (tx) return financeApi.updateTx(tx.id, base);
    const images = files.length ? (await uploadImages(files)).map((i) => i.url) : [];
    return financeApi.addTx(portfolioId, { ...base, coinId: coin.trim().toUpperCase(), images });
  });

  const total = num(price) * num(amount);

  return (
    <form
      className="space-y-3 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        if (!(num(price) > 0) || !(num(amount) > 0)) return setError('Price and amount must be positive numbers.');
        if (!coin.trim()) return setError('Coin is required.');
        save.mutate(undefined, { onSuccess: onDone, onError: (err) => setError(errorMessage(err)) });
      }}
    >
      <h2 className="text-lg font-semibold">{tx ? `Edit transaction — ${tx.coinId}` : fixedCoin ? `Add ${fixedCoin} transaction` : 'Add transaction'}</h2>
      <TypeTabs value={type} onChange={setType} />
      {!tx && !fixedCoin && (
        <Field label="Coin (e.g. BTC, ETH)">
          <Input
            autoFocus
            value={coin}
            onChange={(e) => setCoin(e.target.value.toUpperCase())}
            onBlur={async () => {
              if (!coin.trim()) return;
              const p = await spotPrice(coin);
              if (p != null) setPrice(String(p));
            }}
            placeholder="BTC"
          />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount">
          <Input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.5" />
        </Field>
        <Field label="Price (USD)">
          <Input type="number" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Fee (USD)">
          <Input type="number" min="0" step="any" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Date & time">
          <Input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {Number.isFinite(total) && total > 0 && (
        <div className="flex justify-between rounded-lg border border-line bg-subtle px-3 py-2 text-sm">
          <span className="text-fg-muted">Estimated total</span>
          <strong className="tabular-nums">{formatUsd(total)}</strong>
        </div>
      )}
      <Field label="Note">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="DCA buy, rationale, or context" />
      </Field>
      {!tx && (
        <Field label="Reference images">
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            className="block w-full text-sm text-fg-muted file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:text-fg"
          />
        </Field>
      )}
      {error && <Alert>{error}</Alert>}
      <Button variant="primary" className="w-full" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : tx ? 'Save changes' : `Add ${type.toUpperCase()} transaction`}
      </Button>
    </form>
  );
}

export function NoteForm({ portfolioId, coinId, current, onDone }: { portfolioId: string; coinId: string; current: string | null; onDone: () => void }) {
  const [value, setValue] = useState(current ?? '');
  const save = useFinanceMutation(() => financeApi.setNote(portfolioId, coinId, value.trim() || null));
  return (
    <form
      className="space-y-3 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined, { onSuccess: onDone });
      }}
    >
      <h2 className="text-lg font-semibold">Note — {coinId}</h2>
      <Textarea autoFocus rows={5} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Add a note for this holding…" />
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onDone}>Cancel</Button>
        <Button variant="primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button>
      </div>
    </form>
  );
}

const EPS = 1e-8;

export function TransferForm({
  portfolioId,
  coinId,
  available,
  onDone,
}: {
  portfolioId: string;
  coinId: string;
  available: number;
  onDone: (moved: { targetId: string; full: boolean }) => void;
}) {
  const portfolios = usePortfolios();
  const others = (portfolios.data ?? []).filter((p) => p.id !== portfolioId);
  const [target, setTarget] = useState('');
  const [amountInput, setAmountInput] = useState(available > 0 ? String(available) : '');
  const amount = Number(amountInput);
  const historyOnly = available <= 0;
  const valid = historyOnly || (amountInput.trim() !== '' && amount > 0 && amount <= available + EPS);
  const full = historyOnly || amount >= available - EPS;
  const move = useFinanceMutation(() =>
    financeApi.transfer(portfolioId, { coinId, targetPortfolioId: target, amount: full ? undefined : amount }),
  );

  return (
    <form
      className="space-y-3 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        move.mutate(undefined, { onSuccess: () => onDone({ targetId: target, full }) });
      }}
    >
      <h2 className="text-lg font-semibold">Transfer {coinId}</h2>
      <p className="text-sm text-fg-muted">
        Move {coinId} into another portfolio at its average cost — no profit or loss is realized. If the destination already holds {coinId}, the positions merge.
      </p>
      <Field label="Destination portfolio">
        <Select className="w-full" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{portfolios.isLoading ? 'Loading…' : 'Select a portfolio…'}</option>
          {others.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </Select>
      </Field>
      {historyOnly ? (
        <p className="text-sm text-fg-muted">This position is closed — its transaction history moves across in full.</p>
      ) : (
        <>
          <Field label={`Quantity · available ${formatAmount(available, coinId)}`}>
            <div className="flex gap-2">
              <Input type="number" step="any" min="0" value={amountInput} onChange={(e) => setAmountInput(e.target.value)} />
              <Button type="button" onClick={() => setAmountInput(String(available))}>Max</Button>
            </div>
          </Field>
          <div className="grid grid-cols-3 gap-2">
            {[25, 50, 75].map((pct) => (
              <Button key={pct} type="button" size="sm" onClick={() => setAmountInput(String((available * pct) / 100))}>
                {pct}%
              </Button>
            ))}
          </div>
          <p className="text-xs text-fg-muted">
            {!valid
              ? `Enter a quantity between 0 and ${formatAmount(available, coinId)}.`
              : full
                ? 'Moving the whole position — its transaction history moves with it.'
                : `${formatAmount(available - amount, coinId)} stays here. The moved units are booked as a transfer pair at average cost, not as a trade.`}
          </p>
        </>
      )}
      {move.error && <Alert>{errorMessage(move.error)}</Alert>}
      <div className="flex justify-end gap-2">
        <Button variant="primary" disabled={!target || !valid || move.isPending}>{move.isPending ? 'Transferring…' : 'Transfer'}</Button>
      </div>
    </form>
  );
}

export function ConfirmDelete({ title, text, onConfirm, onCancel, pending }: { title: string; text: string; onConfirm: () => void; onCancel: () => void; pending: boolean }) {
  return (
    <div className="space-y-4 p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-fg-secondary">{text}</p>
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <button className="btn btn-danger" onClick={onConfirm} disabled={pending}>{pending ? 'Deleting…' : 'Delete'}</button>
      </div>
    </div>
  );
}
