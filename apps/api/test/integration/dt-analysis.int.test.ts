import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AnalysisService } from '../../src/isolated/daytrading/analysis.service';
import { DtAnalysisEntity } from '../../src/isolated/daytrading/dt-analysis.entity';
import { newId } from '../../src/platform/database/ids';
import { freshDb, IT_URL } from './db';

const img = '/api/uploads/images/aW1hZ2VzL2EucG5n';

describe.skipIf(!IT_URL)('day trading: your analyses', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let service: AnalysisService;

  beforeAll(async () => {
    db = await freshDb([DtAnalysisEntity]);
    service = new AnalysisService(db.ds.getRepository(DtAnalysisEntity));
  });
  afterAll(async () => db?.drop());
  beforeEach(() => db.ds.query('DELETE FROM dt_analysis'));

  it('keeps the text as typed and its images, newest first, a page at a time', async () => {
    const a = await service.add({ text: 'BTC yếu\n\n  - chờ 48k 📉', images: [img] });
    const b = await service.add({ text: 'hai', images: [] });
    const c = await service.add({ text: 'ba', images: [] });
    const first = await service.list({ limit: 2 });
    expect(first.items.map((x) => x.id)).toEqual([c.id, b.id]);
    const rest = await service.list({ limit: 2, cursor: first.nextCursor! });
    expect(rest).toEqual({ items: [a], nextCursor: null });
    expect(rest.items[0]).toMatchObject({ text: 'BTC yếu\n\n  - chờ 48k 📉', images: [img] });
  });

  it('changes one, keeping when it was written', async () => {
    const a = await service.add({ text: 'cũ', images: [img] });
    const b = await service.update(a.id, { text: 'mới', images: [] });
    expect(b).toMatchObject({ id: a.id, text: 'mới', images: [], createdAt: a.createdAt });
    expect((await service.list({ limit: 10 })).items).toEqual([b]);
  });

  it('deletes one, and says so when there is none', async () => {
    const a = await service.add({ text: 'x', images: [] });
    await service.remove(a.id);
    expect((await service.list({ limit: 10 })).items).toEqual([]);
    await expect(service.remove(a.id)).rejects.toThrow('not found');
    await expect(service.update(newId(), { text: 'x', images: [] })).rejects.toThrow('not found');
  });
});
