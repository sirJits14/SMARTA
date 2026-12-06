import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({ getDocs: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db, name) => ['collection', name],
  where: (...a) => ['where', ...a],
  orderBy: (...a) => ['orderBy', ...a],
  limit: (n) => ['limit', n],
  startAfter: (d) => ['startAfter', d],
  query: (...parts) => parts,
  getDocs: fs.getDocs,
  Timestamp: { fromMillis: (ms) => ({ ms }) },
}));
vi.mock('../firebase.js', () => ({ db: {} }));

import { BATCH_LOG_PAGE, batchLogQuery, fetchBatchLogPage } from './idCardBatchLog.js';

beforeEach(() => fs.getDocs.mockReset());

describe('batchLogQuery', () => {
  it('reads the school year newest first, from a start time', () => {
    expect(batchLogQuery({ schoolYear: '2026-2027', fromMs: 5 })).toEqual([
      ['collection', 'id_card_batch_log'], ['where', 'schoolYear', '==', '2026-2027'], ['where', 'at', '>=', { ms: 5 }],
      ['orderBy', 'at', 'desc'], ['limit', 50],
    ]);
  });
  it('reads one learner across years, by event, after the last row', () => {
    expect(batchLogQuery({ schoolYear: '2026-2027', studentId: 's1', event: 'printed', after: 'DOC' })).toEqual([
      ['collection', 'id_card_batch_log'], ['where', 'studentId', '==', 's1'], ['where', 'event', '==', 'printed'],
      ['orderBy', 'at', 'desc'], ['startAfter', 'DOC'], ['limit', 50],
    ]);
  });
});

describe('fetchBatchLogPage', () => {
  it('returns rows with ids, the last document and whether more may follow', async () => {
    const docs = Array.from({ length: BATCH_LOG_PAGE }, (_, i) => ({ id: `L${i}`, data: () => ({ event: 'added' }) }));
    fs.getDocs.mockResolvedValue({ docs, size: docs.length });
    const page = await fetchBatchLogPage({ schoolYear: 'SY' });
    expect(page.rows[0]).toEqual({ id: 'L0', event: 'added' });
    expect(page.last).toBe(docs.at(-1));
    expect(page.more).toBe(true);
  });
  it('says no more after a short page', async () => {
    fs.getDocs.mockResolvedValue({ docs: [], size: 0 });
    expect(await fetchBatchLogPage({ schoolYear: 'SY' })).toEqual({ rows: [], last: null, more: false });
  });
});
