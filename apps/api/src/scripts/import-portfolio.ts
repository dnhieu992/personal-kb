/**
 * One-shot import: market-analysis portfolios → Finance / My Portfolio (finance_* tables).
 *
 * Only the CURRENT, still-open cycle of each coin comes across: for every coin, the transactions after
 * the last time its held amount fell to zero (`currentCycleTransactions`). Coins that are fully sold
 * bring nothing; soft-deleted rows are skipped. Holding notes come along for the coins that do.
 * Ids are UUID v5 of the source ids, so the run is deterministic; it refuses to run into a
 * non-empty finance_portfolio unless --force (which only replaces the rows it imported before).
 *
 * Usage (after `node dist/migrate.js`):
 *   MA_DATABASE_URL=mysql://…/market_analysis DATABASE_URL=mysql://…/personal_kb_v2 node dist/scripts/import-portfolio.js [--dry-run] [--force]
 */
import { currentCycleTransactions } from '@pkb/contracts';
import { createConnection, RowDataPacket } from 'mysql2/promise';
import { v5 } from 'uuid';
import { loadDotenv } from '../platform/config/load-dotenv';

const NS = '2f9c3c58-5b8e-4b8f-9a0e-6d1c7e4f1a21';
const idFor = (kind: string, id: string) => v5(`market-analysis:${kind}:${id}`, NS);

type Row = RowDataPacket & Record<string, any>;
type SrcTx = {
  id: string; portfolioId: string; coinId: string; type: 'buy' | 'sell'; price: number; amount: number; totalValue: number;
  fee: number; note: string | null; images: unknown; transactedAt: string; createdAt: Date;
};

async function main() {
  loadDotenv();
  const dry = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');
  const srcUrl = process.env.MA_DATABASE_URL;
  const dstUrl = process.env.DATABASE_URL;
  if (!srcUrl || !dstUrl) throw new Error('MA_DATABASE_URL and DATABASE_URL are required');

  const src = await createConnection({ uri: srcUrl, timezone: 'Z', decimalNumbers: true });
  const dst = await createConnection({ uri: dstUrl, timezone: 'Z' });
  try {
    const [portfolios] = await src.query<Row[]>('SELECT id, name, description, totalCapital, createdAt FROM portfolios ORDER BY createdAt');
    const [txRows] = await src.query<Row[]>(
      'SELECT id, portfolioId, coinId, type, price, amount, totalValue, fee, note, images, transactedAt, createdAt ' +
        'FROM transactions WHERE deletedAt IS NULL',
    );
    const [noteRows] = await src.query<Row[]>('SELECT portfolioId, coinId, note FROM holdings WHERE note IS NOT NULL AND note <> ""');

    const plan = portfolios.map((p) => {
      const mine = txRows.filter((t) => t.portfolioId === p.id);
      const coins = [...new Set(mine.map((t) => t.coinId as string))].sort();
      const kept = coins.flatMap((coinId) =>
        currentCycleTransactions(
          mine.filter((t) => t.coinId === coinId).map((t): SrcTx => ({ ...(t as unknown as SrcTx), transactedAt: (t.transactedAt as Date).toISOString() })),
        ),
      );
      const keptCoins = new Set(kept.map((t) => t.coinId));
      return { p, total: mine.length, kept, keptCoins, notes: noteRows.filter((n) => n.portfolioId === p.id && keptCoins.has(n.coinId)) };
    });

    for (const { p, total, kept, keptCoins } of plan) {
      console.log(`${p.name}: ${kept.length}/${total} transactions, ${keptCoins.size} open coins (${[...keptCoins].join(', ')})`);
    }
    if (dry) return console.log('--dry-run: nothing written');

    const ids = plan.map(({ p }) => idFor('portfolio', p.id));
    const [[{ n }]] = await dst.query<Row[]>('SELECT COUNT(*) AS n FROM finance_portfolio WHERE id NOT IN (?)', [ids]);
    const [[{ m }]] = await dst.query<Row[]>('SELECT COUNT(*) AS m FROM finance_portfolio WHERE id IN (?)', [ids]);
    if (n > 0) throw new Error(`finance_portfolio has ${n} portfolio(s) not from this import — refusing to touch it`);
    if (m > 0 && !force) throw new Error('Already imported — pass --force to replace the imported portfolios');

    await dst.beginTransaction();
    try {
      await dst.query('DELETE FROM finance_portfolio WHERE id IN (?)', [ids]); // cascades to ledger + notes
      for (const { p, kept, notes } of plan) {
        const pid = idFor('portfolio', p.id);
        await dst.query('INSERT INTO finance_portfolio (id, name, description, totalCapital, createdAt) VALUES (?, ?, ?, ?, ?)', [
          pid, p.name, p.description ?? null, p.totalCapital ?? null, p.createdAt,
        ]);
        for (const t of kept) {
          const images = typeof t.images === 'string' ? JSON.parse(t.images) : (t.images ?? []);
          await dst.query(
            'INSERT INTO finance_transaction (id, portfolioId, coinId, type, price, amount, totalValue, fee, note, images, transactedAt, createdAt) ' +
              'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
              idFor('tx', t.id), pid, t.coinId, t.type, t.price, t.amount, t.totalValue, t.fee ?? 0, t.note ?? null,
              JSON.stringify(images), new Date(t.transactedAt), t.createdAt,
            ],
          );
        }
        for (const note of notes) {
          await dst.query('INSERT INTO finance_holding_note (portfolioId, coinId, note) VALUES (?, ?, ?)', [pid, note.coinId, note.note]);
        }
      }
      await dst.commit();
      console.log('Imported.');
    } catch (e) {
      await dst.rollback();
      throw e;
    }
  } finally {
    await src.end();
    await dst.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
