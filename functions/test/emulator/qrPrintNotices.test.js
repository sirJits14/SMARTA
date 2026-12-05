import { beforeEach, describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { db, clearAll, seedSchool } from './helpers.js';
import { notePrintedFromQueue, PRINT_NOTICES } from '../../src/handlers/qrPrintNotices.js';
import { inboxRef } from '../../src/handlers/schoolAccess.js';
import { onIdCardBatchDeleted, onIdCardApprovedDeleted } from '../../index.js';

const year = '2026-2027';
const batchEntry = (ms = 1000, over = {}) => ({ addedAt: Timestamp.fromMillis(ms), addedBy: 'admin@x.test', ...over });
const approvedEntry = (ms = 1000) => ({ approvedAt: Timestamp.fromMillis(ms), approvedByName: 'Reg', requestId: 'lr1', schoolYear: year });
const printed = (ms, lrn = '100000000001') => ({ idCard: { printedAt: Timestamp.fromMillis(ms), printedBy: 'admin@x.test', lrn } });
const notices = async () => (await db().collection(PRINT_NOTICES).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const inbox = async (key) => (await inboxRef(db(), 'adv', `qrPrinted:${key}`).get()).data();

beforeEach(async () => {
  await clearAll(); await seedSchool();
  await db().doc('settings/app').set({ currentSchoolYear: year, passPickupPlace: 'the Guidance Office' });
  await db().doc('sections/SEC1').update({ schoolAdviserUid: 'adv' });
  await db().doc('students/S1').update({ status: 'active', ...printed(5000) });
});

describe('notePrintedFromQueue', () => {
  it('is wired as delete triggers', () => {
    expect(typeof onIdCardBatchDeleted).toBe('function');
    expect(typeof onIdCardApprovedDeleted).toBe('function');
  });
  it('records a card printed from the Saved batch and tells the section adviser', async () => {
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry())).toBe(true);
    expect(await notices()).toEqual([{ id: 'S1_5000', studentId: 'S1', sectionId: 'SEC1', schoolYear: year, adviserUid: 'adv',
      displayName: 'Ana B. Cruz', lrn: '100000000001', printedAt: Timestamp.fromMillis(5000), printedBy: 'admin@x.test', createdAt: expect.any(Timestamp) }]);
    expect(await inbox('S1_5000')).toMatchObject({ type: 'qr_card_printed', studentId: 'S1', title: 'QR card ready',
      body: 'QR card for Ana B. Cruz is ready for pick-up at the Guidance Office.' });
  });
  it('records a card printed from Recently approved', async () => {
    expect(await notePrintedFromQueue(db(), 'S1', approvedEntry())).toBe(true);
    expect(await notices()).toHaveLength(1);
  });
  it('writes one notice when the learner left both queues in the same print, and none on a retry', async () => {
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry())).toBe(true);
    expect(await notePrintedFromQueue(db(), 'S1', approvedEntry())).toBe(false);
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry())).toBe(false);
    expect(await notices()).toHaveLength(1);
  });
  it('writes nothing when the entry was removed, dismissed or moved without a print', async () => {
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry(9000))).toBe(false); // printed before it was queued
    await db().doc('students/S1').update({ idCard: null });
    expect(await notePrintedFromQueue(db(), 'S1', approvedEntry())).toBe(false); // never printed
    expect(await notices()).toEqual([]);
  });
  it('writes nothing for a card printed for an old LRN', async () => {
    await db().doc('students/S1').update(printed(5000, '999'));
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry())).toBe(false);
  });
  it('leaves batch entries of real reprint requests to the request flow', async () => {
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry(1000, { requestId: 'r1' }))).toBe(false);
  });
  it('writes nothing when the section has no adviser account, or the learner is not enrolled', async () => {
    await db().doc('sections/SEC1').update({ schoolAdviserUid: null });
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry())).toBe(false);
    await db().doc('sections/SEC1').update({ schoolAdviserUid: 'adv' });
    await db().doc(`enrollments/S1_${year}`).update({ status: 'dropped' });
    expect(await notePrintedFromQueue(db(), 'S1', batchEntry())).toBe(false);
    expect(await notices()).toEqual([]);
  });
});
