import { beforeEach, describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { db, clearAll, seedSchool } from './helpers.js';
import { requestQrReprints, withdrawQrReprint, getQrReprintRequests, listQrReprintRequests, approveQrReprint, declineQrReprint, closePrintedQrReprints } from '../../src/handlers/qrReprints.js';
import { inboxRef } from '../../src/handlers/schoolAccess.js';
import { requestQrReprintsFn, withdrawQrReprintFn, getQrReprintRequestsFn } from '../../index.js';

export const year = '2026-2027';
export const NOW = new Date('2026-12-04T08:00:00+08:00');
const school = (uid = 'adv') => ({ db: db(), now: () => NOW, uid, email: `${uid}@deped.gov.ph`, displayName: 'Ava Adviser', authTime: Math.floor(NOW.getTime() / 1000) });
const ask = (items, uid = 'adv', over = {}) => requestQrReprints(school(uid), { sectionId: uid === 'adv2' ? 'SEC2' : 'SEC1', items, ...over });
const item = (studentId = 'S1', reason = 'lost') => ({ studentId, reason });
const request = async (id) => (await db().doc(`qr_reprint_requests/${id}`).get()).data();
// An enrolled, active learner whose card was printed for their LRN, unless overridden.
async function learner(id, sectionId = 'SEC1', over = {}) {
  await db().doc(`students/${id}`).set({ lrn: `lrn-${id}`, firstName: id, lastName: 'Test', status: 'active',
    idCard: { printedAt: Timestamp.fromMillis(1), printedBy: 'admin@x.test', lrn: `lrn-${id}` }, ...over });
  await db().doc(`enrollments/${id}_${year}`).set({ studentId: id, sectionId, schoolYear: year, status: 'enrolled' });
}

beforeEach(async () => {
  await clearAll(); await seedSchool();
  const d = db();
  await d.doc('settings/app').set({ currentSchoolYear: year, passPickupPlace: 'the Guidance Office' });
  await d.doc('sections/SEC2').set({ name: 'Mabini', gradeLevel: 7, schoolYear: year });
  await d.doc('school_accounts/adv').set({ displayName: 'Ava Adviser', assignments: [{ role: 'adviser', schoolYear: year, sectionId: 'SEC1', gradeLevel: 7 }] });
  await d.doc('school_accounts/adv2').set({ assignments: [{ role: 'adviser', schoolYear: year, sectionId: 'SEC2', gradeLevel: 7 }] });
  await d.doc('students/S1').update({ status: 'active', idCard: { printedAt: Timestamp.fromMillis(1), printedBy: 'admin@x.test', lrn: '100000000001' } });
  await learner('S3');
  await learner('S4', 'SEC1', { idCard: null });
});

describe('requestQrReprints', () => {
  it('is wired as callables', () => {
    for (const fn of [requestQrReprintsFn, withdrawQrReprintFn, getQrReprintRequestsFn]) expect(typeof fn).toBe('function');
  });
  it('files an open pending request with the learner details and an audit row without the note', async () => {
    const { created, skipped } = await ask([item('S1', 'lost'), item('S3', 'damaged')], 'adv', { note: ' Lost on the bus ' });
    expect(skipped).toEqual([]);
    expect(await request(created[0].requestId)).toEqual({
      studentId: 'S1', sectionId: 'SEC1', sectionName: 'Rizal', gradeLevel: 7, schoolYear: year, reason: 'lost', note: 'Lost on the bus',
      status: 'pending', open: true, displayName: 'Ana B. Cruz', lrn: '100000000001', requestedByUid: 'adv', requestedByName: 'Ava Adviser',
      requestedByEmail: 'adv@deped.gov.ph', createdAt: expect.any(Timestamp),
    });
    const rows = (await db().collection('audit_log').where('targetType', '==', 'qr_reprint_request').get()).docs.map((d) => d.data());
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain('bus');
  });
  it('files for a learner with no SIMS print record, and skips one already requested', async () => {
    await ask([item('S3')]);
    const { created, skipped } = await ask([item('S4'), item('S3')]);
    expect(created.map((c) => c.studentId)).toEqual(['S4']);
    expect(skipped).toEqual([{ studentId: 'S3', reason: 'already-requested' }]);
  });
  it('refuses another class, a missing reason and more than 40 open requests', async () => {
    await expect(requestQrReprints(school('adv2'), { sectionId: 'SEC1', items: [item('S1')] })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(ask([{ studentId: 'S1', reason: 'new' }])).rejects.toMatchObject({ code: 'invalid-argument' });
    const batch = db().batch();
    for (let i = 0; i < 40; i += 1) batch.set(db().collection('qr_reprint_requests').doc(), { requestedByUid: 'adv', open: true, schoolYear: year, status: 'pending' });
    await batch.commit();
    await expect(ask([item('S1')])).rejects.toMatchObject({ code: 'resource-exhausted' });
  });
  it('skips learners queued in the Saved batch or Recently approved', async () => {
    await db().doc('id_card_batch/S3').set({ addedAt: Timestamp.fromMillis(2000), addedBy: 'admin@x.test' });
    await db().doc('id_card_approved/S4').set({ approvedAt: Timestamp.fromMillis(3000), requestId: 'lr1', schoolYear: year });
    const { created, skipped } = await ask([item('S1'), item('S3'), item('S4')]);
    expect(created.map((c) => c.studentId)).toEqual(['S1']);
    expect(skipped).toEqual([{ studentId: 'S3', reason: 'queued' }, { studentId: 'S4', reason: 'queued' }]);
  });
});

describe('withdrawQrReprint', () => {
  it('withdraws the adviser\'s own pending request and frees the learner', async () => {
    const { created: [{ requestId }] } = await ask([item('S1')]);
    await expect(withdrawQrReprint(school('adv2'), { requestId })).rejects.toMatchObject({ code: 'not-found' });
    await withdrawQrReprint(school(), { requestId });
    expect(await request(requestId)).toMatchObject({ status: 'withdrawn', open: false, decidedAt: expect.any(Timestamp) });
    expect((await ask([item('S1')])).created).toHaveLength(1);
  });
  it('refuses a request that is no longer pending', async () => {
    const { created: [{ requestId }] } = await ask([item('S1')]);
    await db().doc(`qr_reprint_requests/${requestId}`).update({ status: 'approved' });
    await expect(withdrawQrReprint(school(), { requestId })).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});

describe('getQrReprintRequests', () => {
  it('lists the class with blockers and the adviser\'s requests, newest first', async () => {
    await ask([item('S1')]);
    const { learners, requests } = await getQrReprintRequests(school(), { sectionId: 'SEC1' });
    expect(learners.map((l) => [l.studentId, l.blocker])).toEqual([['S1', 'already-requested'], ['S3', null], ['S4', null]]);
    expect(requests).toEqual([expect.objectContaining({ studentId: 'S1', reason: 'lost', status: 'pending', declineReason: '' })]);
  });
  it('blocks queued learners and shows them as waiting for print, unless a real request is open', async () => {
    await db().doc('id_card_batch/S3').set({ addedAt: Timestamp.fromMillis(2000), addedBy: 'admin@x.test' });
    await db().doc('id_card_approved/S4').set({ approvedAt: Timestamp.fromMillis(3000), approvedByName: 'Reg', requestId: 'lr1', schoolYear: year });
    await ask([item('S1')]);
    await db().doc('id_card_batch/S1').set({ addedAt: Timestamp.fromMillis(4000), addedBy: 'admin@x.test' });
    const { learners, requests } = await getQrReprintRequests(school(), { sectionId: 'SEC1' });
    expect(learners.map((l) => [l.studentId, l.blocker])).toEqual([['S1', 'already-requested'], ['S3', 'queued'], ['S4', 'queued']]);
    expect(requests.map((r) => [r.kind, r.studentId, r.status])).toEqual([
      ['request', 'S1', 'pending'], ['queued', 'S4', 'queued'], ['queued', 'S3', 'queued'],
    ]);
    expect(requests.find((r) => r.studentId === 'S3')).toMatchObject({ id: 'queued_S3', createdAt: 2000, reason: '', decidedAt: null });
  });
  it('shows the adviser\'s print notices for this class as done', async () => {
    await db().doc('qr_print_notices/S3_7000').set({ studentId: 'S3', sectionId: 'SEC1', schoolYear: year, adviserUid: 'adv',
      displayName: 'S3 Test', lrn: 'lrn-S3', printedAt: Timestamp.fromMillis(7000), printedBy: 'admin@x.test' });
    await db().doc('qr_print_notices/S9_7000').set({ studentId: 'S9', sectionId: 'SEC1', schoolYear: year, adviserUid: 'someone-else',
      displayName: 'Other', lrn: 'x', printedAt: Timestamp.fromMillis(7000) });
    const { learners, requests } = await getQrReprintRequests(school(), { sectionId: 'SEC1' });
    expect(requests).toEqual([{ id: 'S3_7000', kind: 'done', studentId: 'S3', displayName: 'S3 Test', reason: '', note: '',
      status: 'done', declineReason: '', createdAt: 7000, decidedAt: 7000 }]);
    expect(learners.find((l) => l.studentId === 'S3').blocker).toBeNull();
  });
});

const admin = () => ({ db: db(), now: () => NOW, uid: 'admin', email: 'admin@x.test', profile: { name: 'Ada Admin' } });
const batchLog = async (studentId) => (await db().collection('id_card_batch_log').where('studentId', '==', studentId).get()).docs.map((d) => d.data());
const inbox = async (uid, requestId) => (await inboxRef(db(), uid, `qrReprint:${requestId}`).get()).data();
const filed = async (studentId = 'S1') => (await ask([item(studentId)])).created[0].requestId;

describe('listQrReprintRequests', () => {
  it('lists waiting requests oldest first with the current LRN', async () => {
    const first = await filed('S1');
    const second = await filed('S3');
    const { requests, truncated } = await listQrReprintRequests(admin(), {});
    expect(truncated).toBe(false);
    expect(requests.map((r) => r.id)).toEqual([first, second]);
    expect(requests[0]).toMatchObject({ studentId: 'S1', lrn: '100000000001', sectionName: 'Rizal', gradeLevel: 7, reason: 'lost',
      requestedByName: 'Ava Adviser', status: 'pending', blocker: null, inBatch: false });
  });
  it('refuses an unknown status', async () => {
    await expect(listQrReprintRequests(admin(), { status: 'withdrawn' })).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('approveQrReprint', () => {
  it('approves into the Saved batch', async () => {
    const id = await filed();
    await approveQrReprint(admin(), { requestId: id });
    expect(await request(id)).toMatchObject({ status: 'approved', open: true, approvedBy: 'admin@x.test', approvedAt: expect.any(Timestamp) });
    expect((await db().doc('id_card_batch/S1').get()).data()).toEqual({ addedAt: expect.any(Timestamp), addedBy: 'admin@x.test', addedByName: 'Ada Admin',
      requestId: id, source: 'qr', approvedBy: 'Ada Admin', requestedBy: 'Ava Adviser' });
    expect(await batchLog('S1')).toEqual([{
      studentId: 'S1', lrn: '100000000001', name: 'CRUZ, ANA B.', sectionId: 'SEC1', sectionLabel: 'Grade 7 - Rizal', schoolYear: year,
      event: 'added', actor: 'admin@x.test', actorName: 'Ada Admin', at: expect.any(Timestamp), source: 'qr', approvedBy: 'Ada Admin',
      requestedBy: 'Ava Adviser', reprint: true, seeded: false,
    }]);
    const [row] = (await listQrReprintRequests(admin(), { status: 'approved' })).requests;
    expect(row).toMatchObject({ id, inBatch: true });
  });
  it('adds an approved request back after it left the batch, and refuses a second approval while it is in', async () => {
    const id = await filed();
    await approveQrReprint(admin(), { requestId: id });
    await expect(approveQrReprint(admin(), { requestId: id })).rejects.toMatchObject({ code: 'failed-precondition' });
    await db().doc('id_card_batch/S1').delete();
    await approveQrReprint(admin(), { requestId: id });
    expect((await db().doc('id_card_batch/S1').get()).exists).toBe(true);
  });
  it('keeps a batch entry the admin added by hand, and a later decline leaves it', async () => {
    const id = await filed();
    const entry = { addedAt: Timestamp.fromMillis(2), addedBy: 'other@x.test' };
    await db().doc('id_card_batch/S1').set(entry);
    await approveQrReprint(admin(), { requestId: id });
    expect(await request(id)).toMatchObject({ status: 'approved' });
    expect((await db().doc('id_card_batch/S1').get()).data()).toEqual(entry);
    const [row] = (await listQrReprintRequests(admin(), { status: 'approved' })).requests;
    expect(row).toMatchObject({ id, inBatch: true });
    await declineQrReprint(admin(), { requestId: id, reason: 'Duplicate' });
    expect((await db().doc('id_card_batch/S1').get()).data()).toEqual(entry);
    expect(await batchLog('S1')).toEqual([]);
  });
  it('refuses a request that can no longer be met', async () => {
    const id = await filed();
    await db().doc(`enrollments/S1_${year}`).update({ status: 'dropped' });
    await expect(approveQrReprint(admin(), { requestId: id })).rejects.toMatchObject({ code: 'failed-precondition', message: 'This request can no longer be met. Decline it instead.' });
  });
});

describe('declineQrReprint', () => {
  it('declines a waiting request, notifies the adviser and frees the learner', async () => {
    const id = await filed();
    await declineQrReprint(admin(), { requestId: id, reason: ' Card was found ' });
    expect(await request(id)).toMatchObject({ status: 'declined', open: false, declineReason: 'Card was found', decidedBy: 'admin@x.test' });
    expect(await inbox('adv', id)).toMatchObject({ type: 'qr_reprint_request', status: 'declined', title: 'QR reprint request declined', body: 'Ana B. Cruz: Card was found' });
    expect((await ask([item('S1')])).created).toHaveLength(1);
  });
  it('removes the batch entry this request added, but not one added by hand', async () => {
    const id = await filed();
    await approveQrReprint(admin(), { requestId: id });
    await declineQrReprint(admin(), { requestId: id, reason: 'Duplicate' });
    expect((await db().doc('id_card_batch/S1').get()).exists).toBe(false);
    const other = await filed('S3');
    await approveQrReprint(admin(), { requestId: other });
    await db().doc('id_card_batch/S3').set({ addedAt: Timestamp.fromMillis(2), addedBy: 'admin@x.test' });
    await declineQrReprint(admin(), { requestId: other, reason: 'Duplicate' });
    expect((await db().doc('id_card_batch/S3').get()).exists).toBe(true);
  });
  it('logs a decline only when it takes the learner out of the batch', async () => {
    const waiting = await filed();
    await declineQrReprint(admin(), { requestId: waiting, reason: 'Card was found' });
    expect(await batchLog('S1')).toEqual([]);
    const id = await filed('S3');
    await approveQrReprint(admin(), { requestId: id });
    await declineQrReprint(admin(), { requestId: id, reason: 'Duplicate' });
    const events = (await batchLog('S3')).map((e) => e.event).sort();
    expect(events).toEqual(['added', 'declined']);
    expect((await batchLog('S3')).find((e) => e.event === 'declined')).toMatchObject({
      actor: 'admin@x.test', actorName: 'Ada Admin', source: 'qr', approvedBy: 'Ada Admin', requestedBy: 'Ava Adviser',
      sectionId: 'SEC1', sectionLabel: 'Grade 7 - Rizal', schoolYear: year, seeded: false,
    });
  });
  it('needs a reason and refuses a closed request', async () => {
    const id = await filed();
    await expect(declineQrReprint(admin(), { requestId: id, reason: ' ' })).rejects.toMatchObject({ code: 'invalid-argument' });
    await withdrawQrReprint(school(), { requestId: id });
    await expect(declineQrReprint(admin(), { requestId: id, reason: 'Late' })).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});

describe('closePrintedQrReprints', () => {
  const printedAt = (ms) => ({ printedAt: Timestamp.fromMillis(ms), printedBy: 'admin@x.test', lrn: '100000000001' });
  const student = async () => (await db().doc('students/S1').get()).data();
  it('marks the approved request printed and tells the adviser where to pick it up', async () => {
    const id = await filed();
    await approveQrReprint(admin(), { requestId: id });
    const before = await student();
    const after = { ...before, idCard: printedAt(5000) };
    expect(await closePrintedQrReprints(db(), 'S1', before, after)).toBe(1);
    expect(await request(id)).toMatchObject({ status: 'printed', open: false, printedBy: 'admin@x.test', decidedAt: expect.any(Timestamp) });
    expect(await inbox('adv', id)).toMatchObject({ type: 'qr_reprint_request', status: 'printed', title: 'QR card ready',
      body: 'QR card for Ana B. Cruz is ready for pick-up at the Guidance Office.' });
  });
  it('does nothing when printedAt did not change, or the card is for an old LRN', async () => {
    const id = await filed();
    await approveQrReprint(admin(), { requestId: id });
    const before = await student();
    expect(await closePrintedQrReprints(db(), 'S1', before, { ...before, firstName: 'Anna' })).toBe(0);
    expect(await closePrintedQrReprints(db(), 'S1', before, { ...before, idCard: { ...printedAt(6000), lrn: 'old' } })).toBe(0);
    expect((await request(id)).status).toBe('approved');
  });
  it('is idempotent: a repeat call closes nothing and sends no second notice', async () => {
    const id = await filed();
    await approveQrReprint(admin(), { requestId: id });
    const before = await student();
    const after = { ...before, idCard: printedAt(8000) };
    expect(await closePrintedQrReprints(db(), 'S1', before, after)).toBe(1);
    expect(await closePrintedQrReprints(db(), 'S1', before, after)).toBe(0);
    expect((await request(id)).status).toBe('printed');
  });
  it('ignores a deleted student', async () => {
    const before = await student();
    expect(await closePrintedQrReprints(db(), 'S1', before, undefined)).toBe(0);
  });
  it('leaves a waiting (not yet approved) request alone', async () => {
    const id = await filed();
    const before = await student();
    expect(await closePrintedQrReprints(db(), 'S1', before, { ...before, idCard: printedAt(7000) })).toBe(0);
    expect((await request(id)).status).toBe('pending');
  });
});
