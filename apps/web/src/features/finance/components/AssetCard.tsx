'use client';

import { type AssetCategory, assetAllocation, type AssetSummary, type AssetTxType } from '@pkb/contracts';
import { useState } from 'react';
import { errorMessage } from '@/shared/http';
import { Dialog } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icons';
import { Alert, Loading } from '@/shared/ui/kit';
import { Button, cx, Input, Select } from '@/shared/ui/primitives';
import { financeApi, useAssetSummary, useFinanceMutation } from '../api';
import { formatSignedUsd, formatUsd, pnlClass } from '../format';
import { Donut, PALETTE } from './Donut';

/**
 * Total assets card — the asset ledger (deposits / withdrawals / transfers) on the overview, as in
 * market-analysis. Headline = what the book is worth now (coins at market + spendable USDT); the line
 * under it compares that with net deposits.
 */

type Open = AssetTxType | 'HISTORY' | 'CATEGORY' | null;

const TITLE: Record<AssetTxType, string> = { DEPOSIT: 'Nạp tiền', WITHDRAW: 'Rút tiền', TRANSFER: 'Chuyển giữa các danh mục' };
const TYPE_LABEL: Record<AssetTxType, string> = { DEPOSIT: 'Nạp', WITHDRAW: 'Rút', TRANSFER: 'Chuyển' };
const TYPE_TONE: Record<AssetTxType, string> = { DEPOSIT: 'bg-success-soft text-success-text', WITHDRAW: 'bg-danger-soft text-danger-text', TRANSFER: 'bg-info-soft text-info-text' };

const todayLocal = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

export function AssetCard({ prices, loaded }: { prices: Record<string, number>; loaded: boolean }) {
  const q = useAssetSummary();
  const [open, setOpen] = useState<Open>(null);
  if (q.isLoading) return <div className="card p-5"><Loading /></div>;
  if (q.error || !q.data) return <Alert>Could not load the asset ledger.</Alert>;
  const s = q.data;

  const { currentValue, slices } = assetAllocation(s, prices);
  const netFlow = s.totalDepositedUsdt - s.totalWithdrawnUsdt;
  const pnl = currentValue - netFlow;
  const pct = netFlow > 0 ? (pnl / netFlow) * 100 : 0;
  const up = pnl >= 0;
  const close = () => setOpen(null);

  return (
    <section className="card p-5 sm:p-6">
      <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="eyebrow">Total assets · all accounts</p>
          <p className="mt-1 text-[34px] font-semibold leading-tight tabular-nums">{loaded ? formatUsd(currentValue) : '—'}</p>
          {loaded && netFlow > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              <span className={cx('chip', up ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text')}>
                {up ? '▲' : '▼'} {formatSignedUsd(pnl)}
              </span>
              <span className={cx('chip', up ? 'bg-success-soft text-success-text' : 'bg-danger-soft text-danger-text')}>
                {up ? '+' : ''}
                {pct.toFixed(2)}% · all-time
              </span>
            </div>
          )}
          <p className="eyebrow mt-6">Net deposits</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatUsd(netFlow)}</p>
          <p className="text-xs text-fg-subtle">
            Available USDT <span className={cx('font-medium', pnlClass(s.availableUsdt))}>{formatUsd(s.availableUsdt)}</span> = spot {formatUsd(s.spotAllocationUsdt)} − spent on coins{' '}
            {formatUsd(s.spentOnSpotUsdt)} + realized {formatUsd(s.realizedSpotPnlUsdt)} + other buckets {formatUsd(s.liquidUsdt)}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => setOpen('DEPOSIT')}>Deposit</button>
            <button className="btn btn-secondary" onClick={() => setOpen('WITHDRAW')}>Withdraw</button>
            <button className="btn btn-secondary" onClick={() => setOpen('TRANSFER')}>Transfer</button>
            <button className="btn btn-secondary" onClick={() => setOpen('HISTORY')}>History</button>
          </div>
        </div>

        <div>
          <h3 className="section-title mb-3">Capital allocation</h3>
          {loaded && slices.length ? (
            <div className="flex flex-wrap items-center gap-6">
              <Donut slices={slices} />
              <ul className="min-w-[12rem] flex-1 space-y-1.5 text-sm">
                {slices.map((x, i) => (
                  <li key={x.name} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                    <span className="flex-1">
                      {x.name} <span className="text-fg-muted">({formatUsd(x.value).replace(/\.\d+$/, '')})</span>
                    </span>
                    <span className="tabular-nums text-fg-muted">{currentValue > 0 ? Math.round((x.value / currentValue) * 100) : 0}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-fg-muted">{loaded ? 'No data — add a deposit.' : 'loading…'}</p>
          )}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {s.categories.map((c) => (
              <span key={c.id} className="chip bg-muted text-fg-secondary">
                {c.label} · {formatUsd(c.balanceUsdt)}
              </span>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={open === 'DEPOSIT' || open === 'WITHDRAW' || open === 'TRANSFER'} onClose={close}>
        {(open === 'DEPOSIT' || open === 'WITHDRAW' || open === 'TRANSFER') && <LedgerForm key={open} type={open} categories={s.categories} onDone={close} />}
      </Dialog>
      <Dialog open={open === 'HISTORY'} onClose={close} wide>
        {open === 'HISTORY' && <History summary={s} onAddCategory={() => setOpen('CATEGORY')} />}
      </Dialog>
      <Dialog open={open === 'CATEGORY'} onClose={() => setOpen('HISTORY')}>
        {open === 'CATEGORY' && <CategoryForm onDone={() => setOpen('HISTORY')} />}
      </Dialog>
    </section>
  );
}

function LedgerForm({ type, categories, onDone }: { type: AssetTxType; categories: AssetCategory[]; onDone: () => void }) {
  const needsFrom = type !== 'DEPOSIT';
  const needsTo = type !== 'WITHDRAW';
  const [amount, setAmount] = useState('');
  const [fromId, setFromId] = useState(categories[0]?.id ?? '');
  const [toId, setToId] = useState(type === 'TRANSFER' ? categories[1]?.id ?? '' : categories[0]?.id ?? '');
  const [date, setDate] = useState(todayLocal());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation(() =>
    financeApi.addAssetTx({
      type,
      amountUsdt: Number(amount),
      fromCategoryId: needsFrom ? fromId : null,
      toCategoryId: needsTo ? toId : null,
      note: note.trim() || null,
      // Date-only input → noon local, so a timezone shift cannot move it a day.
      occurredAt: new Date(`${date}T12:00:00`).toISOString(),
    }),
  );
  const pick = (value: string, set: (v: string) => void) => (
    <Select className="w-full" value={value} onChange={(e) => set(e.target.value)}>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label} ({formatUsd(c.balanceUsdt)})
        </option>
      ))}
    </Select>
  );
  return (
    <form
      className="space-y-3 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        if (!(Number(amount) > 0)) return setError('Số tiền phải lớn hơn 0');
        save.mutate(undefined, { onSuccess: onDone, onError: (err) => setError(errorMessage(err)) });
      }}
    >
      <h2 className="text-lg font-semibold">{TITLE[type]}</h2>
      <label className="block">
        <span className="label">Số tiền (USDT)</span>
        <Input autoFocus type="number" min="0" step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
      </label>
      {needsFrom && (
        <label className="block">
          <span className="label">{type === 'TRANSFER' ? 'Từ danh mục' : 'Danh mục rút'}</span>
          {pick(fromId, setFromId)}
        </label>
      )}
      {needsTo && (
        <label className="block">
          <span className="label">{type === 'TRANSFER' ? 'Đến danh mục' : 'Danh mục nhận'}</span>
          {pick(toId, setToId)}
        </label>
      )}
      <label className="block">
        <span className="label">Ngày</span>
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">Ghi chú</span>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tuỳ chọn" maxLength={500} />
      </label>
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onDone}>Huỷ</Button>
        <Button variant="primary" disabled={save.isPending}>{save.isPending ? 'Đang lưu…' : 'Lưu'}</Button>
      </div>
    </form>
  );
}

function History({ summary, onAddCategory }: { summary: AssetSummary; onAddCategory: () => void }) {
  const label = new Map(summary.categories.map((c) => [c.id, c.label]));
  const delTx = useFinanceMutation((id: string) => financeApi.removeAssetTx(id));
  const delCat = useFinanceMutation((id: string) => financeApi.removeCategory(id));
  const [confirm, setConfirm] = useState<string | null>(null);
  const used = new Set(summary.transactions.flatMap((t) => [t.fromCategoryId, t.toCategoryId]));
  const error = delTx.error ?? delCat.error;
  return (
    <div className="p-6">
      <h2 className="text-lg font-semibold">Lịch sử giao dịch</h2>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-fg-muted">Danh mục:</span>
        {summary.categories.map((c) => (
          <span key={c.id} className="chip gap-1 bg-muted text-fg-secondary">
            {c.label} · {formatUsd(c.balanceUsdt)}
            {!used.has(c.id) && (
              <button className="text-fg-subtle hover:text-danger-text" title="Xoá danh mục (chưa có giao dịch)" onClick={() => delCat.mutate(c.id)}>
                ✕
              </button>
            )}
          </span>
        ))}
        <button className="btn btn-ghost btn-xs" onClick={onAddCategory}>
          <Icon name="plus" className="h-3.5 w-3.5" /> Thêm danh mục
        </button>
      </div>
      {error && <Alert className="mt-3">{errorMessage(error)}</Alert>}
      {summary.transactions.length === 0 ? (
        <p className="mt-4 text-sm text-fg-muted">Chưa có giao dịch nào. Bấm Deposit để bắt đầu.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-subtle text-2xs font-semibold uppercase tracking-wider text-fg-subtle">
              <tr>
                <th className="px-3 py-2">Ngày</th>
                <th className="px-3 py-2">Loại</th>
                <th className="px-3 py-2">Từ</th>
                <th className="px-3 py-2">Đến</th>
                <th className="px-3 py-2 text-right">Số tiền</th>
                <th className="px-3 py-2">Ghi chú</th>
                <th className="w-20 px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {summary.transactions.map((t) => (
                <tr key={t.id} className="border-b border-line last:border-0">
                  <td className="whitespace-nowrap px-3 py-2">{new Date(t.occurredAt).toLocaleDateString('vi-VN')}</td>
                  <td className="px-3 py-2">
                    <span className={cx('chip', TYPE_TONE[t.type])}>{TYPE_LABEL[t.type]}</span>
                  </td>
                  <td className="px-3 py-2">{t.fromCategoryId ? label.get(t.fromCategoryId) ?? '—' : '—'}</td>
                  <td className="px-3 py-2">{t.toCategoryId ? label.get(t.toCategoryId) ?? '—' : '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatUsd(t.amountUsdt)}</td>
                  <td className="max-w-[14rem] truncate px-3 py-2 text-fg-muted" title={t.note ?? ''}>{t.note ?? ''}</td>
                  <td className="px-3 py-2 text-right">
                    {confirm === t.id ? (
                      <span className="inline-flex gap-1">
                        <button className="btn btn-danger btn-xs" disabled={delTx.isPending} onClick={() => delTx.mutate(t.id, { onSuccess: () => setConfirm(null) })}>
                          Xoá
                        </button>
                        <button className="btn btn-ghost btn-xs" onClick={() => setConfirm(null)}>Huỷ</button>
                      </span>
                    ) : (
                      <button className="btn btn-danger-ghost btn-icon btn-sm" aria-label="Xoá giao dịch" onClick={() => setConfirm(t.id)}>
                        <Icon name="trash" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CategoryForm({ onDone }: { onDone: () => void }) {
  const [label, setLabel] = useState('');
  const [key, setKey] = useState('');
  const autoKey = label.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  const save = useFinanceMutation(() => financeApi.addCategory({ key: key.trim() || autoKey, label: label.trim() }));
  return (
    <form
      className="space-y-3 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined, { onSuccess: onDone });
      }}
    >
      <h2 className="text-lg font-semibold">Thêm danh mục</h2>
      <label className="block">
        <span className="label">Tên</span>
        <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="VD: Ví lạnh, Tiết kiệm" maxLength={60} />
      </label>
      <label className="block">
        <span className="label">Key</span>
        <Input value={key} onChange={(e) => setKey(e.target.value)} placeholder={autoKey || 'cold-wallet'} maxLength={30} />
        <span className="hint">Chữ thường, số, - hoặc _. Để trống sẽ tự tạo từ tên.</span>
      </label>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onDone}>Huỷ</Button>
        <Button variant="primary" disabled={!label.trim() || save.isPending}>{save.isPending ? 'Đang lưu…' : 'Lưu'}</Button>
      </div>
    </form>
  );
}
