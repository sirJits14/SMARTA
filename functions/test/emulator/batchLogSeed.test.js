import { beforeEach, describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { db, clearAll, seedSchool } from './helpers.js';
import { seedBatchLog } from '../../src/lib/batchLogSeed.js';

const year = '2026-2027';
const addedAt = Timestamp.fromMillis(Date.UTC(2026, 10, 1));
const printedAt = Timestamp.fromMillis(Date.UTC(2026, 9, 1));
const get = async (path) => (await db().doc(path).get()).data();
const base = { actorName: '', approvedBy: '', requestedBy: '', reprint: false, seeded: true, schoolYear: year };

beforeEach(async () => {
  await clearAll(); await seedSchool();
  // S1 is enrolled in Rizal (seedSchool); S2 has no enrollment this year.
  await db().doc('students/S1').update({ idCard: { printedAt, printedBy: 'printer@x.test', lrn: '100000000001' } });
  await db().doc('id_card_batch/S1').set({ addedAt, addedBy: 'admin@x.test', requestId: 'Q1' });
  await db().doc('id_card_batch/S2').set({ addedAt, addedBy: 'admin@x.test' });
});

describe('seedBatchLog', () => {
  it('reports in a dry run and writes nothing', async () => {
    expect(await seedBatchLog(db())).toEqual({ added: ['S1', 'S2'], printed: ['S1'], skipped: [] });
    expect((await db().collection('id_card_batch_log').get()).size).toBe(0);
  });

  it('logs current batch learners and each learner\'s latest print', async () => {
    await seedBatchLog(db(), { apply: true });
    expect(await get('id_card_batch_log/seed_added_S1')).toEqual({ ...base, studentId: 'S1', lrn: '100000000001', name: 'CRUZ, ANA B.',
      sectionId: 'SEC1', sectionLabel: 'Grade 7 - Rizal', event: 'added', actor: 'admin@x.test', at: addedAt, source: 'qr' });
    expect(await get('id_card_batch_log/seed_added_S2')).toEqual({ ...base, studentId: 'S2', lrn: '100000000002', name: 'DY, BEN',
      sectionId: '', sectionLabel: '', event: 'added', actor: 'admin@x.test', at: addedAt, source: 'before' });
    expect(await get('id_card_batch_log/seed_printed_S1')).toEqual({ ...base, studentId: 'S1', lrn: '100000000001', name: 'CRUZ, ANA B.',
      sectionId: 'SEC1', sectionLabel: 'Grade 7 - Rizal', event: 'printed', actor: 'printer@x.test', at: printedAt, source: 'before' });
  });

  it('adds nothing on a second run', async () => {
    await seedBatchLog(db(), { apply: true });
    const again = await seedBatchLog(db(), { apply: true });
    expect(again.added).toEqual([]);
    expect(again.printed).toEqual([]);
    expect(again.skipped.map((s) => `${s.kind}:${s.studentId}:${s.reason}`).sort()).toEqual([
      'added:S1:Already seeded.', 'added:S2:Already seeded.', 'printed:S1:Already seeded.',
    ]);
    expect((await db().collection('id_card_batch_log').get()).size).toBe(3);
  });

  it('skips a batch entry with no added time, and refuses to run without a school year', async () => {
    await db().doc('id_card_batch/S2').set({ addedBy: 'admin@x.test' });
    const result = await seedBatchLog(db());
    expect(result.skipped).toEqual([{ studentId: 'S2', kind: 'added', reason: 'No added time.' }]);
    await db().doc('settings/app').set({ currentSchoolYear: null });
    await expect(seedBatchLog(db())).rejects.toThrow('settings/app.currentSchoolYear is not set.');
  });
});
