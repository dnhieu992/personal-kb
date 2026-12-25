import type { DtJournalEntry } from '@pkb/contracts';
import type { DtJournalEntity } from './dt-journal.entity';

export const toEntry = (e: DtJournalEntity): DtJournalEntry => ({
  id: e.id, kind: e.kind, symbol: e.symbol, orderId: e.orderId, reason: e.reason, detail: e.detail, at: e.at.toISOString(), notedAt: e.notedAt?.toISOString() ?? null,
});
