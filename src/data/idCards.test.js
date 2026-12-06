import { beforeEach, describe, expect, it, vi } from 'vitest';

const firestore = vi.hoisted(() => {
  const batches = [];
  return {
    batches,
    collection: vi.fn((_db, name) => ({ path: name })),
    // doc(db, collection, id) for a known id; doc(collectionRef) for a new auto id.
    doc: vi.fn((parent, name, id) => (name === undefined ? { path: `${parent.path}/auto` } : { path: `${name}/${id}` })),
    writeBatch: vi.fn(() => {
      const batch = {
        ops: [],
        set: (...args) => batch.ops.push(['set', ...args]),
        delete: (...args) => batch.ops.push(['delete', ...args]),
        commit: vi.fn().mockResolvedValue(undefined),
      };
      batches.push(batch);
      return batch;
    }),
    serverTimestamp: vi.fn(() => 'SERVER_TIME'),
  };
});

vi.mock('firebase/firestore', () => ({
  collection: firestore.collection,
  doc: firestore.doc,
  writeBatch: firestore.writeBatch,
  serverTimestamp: firestore.serverTimestamp,
}));
vi.mock('../firebase.js', () => ({ db: { kind: 'db' } }));

import { markIdCardsPrinted, addToIdCardBatch, removeFromIdCardBatch, clearIdCardBatch, markBatchPrinted, addApprovedToBatch, dismissApproved } from './idCards.js';

const SY = '2026-2027';
const me = { email: 'admin@bnhs.edu.ph', name: 'Sir Geths' };
const rizal = { id: 'sec1', gradeLevel: 7, name: 'Rizal' };
const ana = { id: 's1', lrn: '111', lastName: 'Cruz', firstName: 'Ana' };
const ben = { id: 's2', lrn: '222', lastName: 'Dy', firstName: 'Ben', idCard: { printedAt: 'EARLIER', lrn: '222' } };
const mark = (lrn) => ({ idCard: { printedAt: 'SERVER_TIME', printedBy: 'admin@bnhs.edu.ph', lrn } });
const sizes = () => firestore.batches.map((b) => b.ops.length);
const learners = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, lrn: String(i), lastName: 'L', firstName: 'F' }));
const item = (student, section = rizal, entry = { addedBy: 'x@y' }) => ({ studentId: student.id, student, section, entry });
const SEARCH = { source: 'search', approvedBy: '', requestedBy: '' };
const LOG = { path: 'id_card_batch_log/auto' };
const logged = (event, over = {}) => ['set', LOG, {
  studentId: 's1', lrn: '111', name: 'CRUZ, ANA', sectionId: 'sec1', sectionLabel: 'Grade 7 - Rizal', schoolYear: SY, event,
  actor: 'admin@bnhs.edu.ph', actorName: 'Sir Geths', at: 'SERVER_TIME', source: 'before', approvedBy: '', requestedBy: '',
  reprint: false, seeded: false, ...over,
}];

beforeEach(() => {
  firestore.batches.length = 0;
  firestore.writeBatch.mockClear();
});

describe('markIdCardsPrinted (By section, Recently approved): unchanged, not logged', () => {
  it('merges the printed mark into each learner and takes them off Recently approved', async () => {
    await markIdCardsPrinted([{ id: 's1', lrn: '111' }, { id: 's2', lrn: '222' }], me);
    expect(firestore.batches[0].ops).toEqual([
      ['set', { path: 'students/s1' }, mark('111'), { merge: true }],
      ['delete', { path: 'id_card_approved/s1' }],
      ['set', { path: 'students/s2' }, mark('222'), { merge: true }],
      ['delete', { path: 'id_card_approved/s2' }],
    ]);
  });
  it('splits 501 learners into batches of 250, 250 and 1 learners (2 operations each)', async () => {
    await markIdCardsPrinted(learners(501), me);
    expect(sizes()).toEqual([500, 500, 2]);
  });
});

describe('adding to the saved batch', () => {
  it('adds a searched learner with who added them, takes them off Recently approved and logs it, in one write', async () => {
    await addToIdCardBatch({ student: ana, section: rizal }, me, SY);
    expect(firestore.batches).toHaveLength(1);
    expect(firestore.batches[0].ops).toEqual([
      ['set', { path: 'id_card_batch/s1' }, { addedAt: 'SERVER_TIME', addedBy: 'admin@bnhs.edu.ph', addedByName: 'Sir Geths', ...SEARCH }],
      ['delete', { path: 'id_card_approved/s1' }],
      logged('added', SEARCH),
    ]);
    expect(firestore.batches[0].commit).toHaveBeenCalledTimes(1);
  });
  it('marks a learner who already had a card as a reprint', async () => {
    await addToIdCardBatch({ student: ben, section: rizal }, me, SY);
    expect(firestore.batches[0].ops[2][2]).toMatchObject({ studentId: 's2', reprint: true });
  });
  it('moves Recently approved learners with who approved and who asked', async () => {
    const approval = { approvedByName: 'Cleo Curriculum', requestedByName: 'Ava Adviser' };
    await addApprovedToBatch([{ student: ana, section: rizal, approval }], me, SY);
    const origin = { source: 'approved', approvedBy: 'Cleo Curriculum', requestedBy: 'Ava Adviser' };
    expect(firestore.batches[0].ops).toEqual([
      ['set', { path: 'id_card_batch/s1' }, { addedAt: 'SERVER_TIME', addedBy: 'admin@bnhs.edu.ph', addedByName: 'Sir Geths', ...origin }],
      ['delete', { path: 'id_card_approved/s1' }],
      logged('added', origin),
    ]);
  });
  it('leaves approver and requester empty when an older approval did not record them', async () => {
    await addApprovedToBatch([{ student: ana, section: rizal, approval: undefined }], me, SY);
    expect(firestore.batches[0].ops[0][2]).toMatchObject({ source: 'approved', approvedBy: '', requestedBy: '' });
  });
  it('moves 251 learners in batches of 166 and 85 learners (3 operations each)', async () => {
    await addApprovedToBatch(learners(251).map((student) => ({ student, section: rizal })), me, SY);
    expect(sizes()).toEqual([498, 255]);
  });
});

describe('removing and clearing', () => {
  it('removes a learner and logs it with how they were added', async () => {
    await removeFromIdCardBatch(item(ana, rizal, { addedBy: 'x@y', requestId: 'Q1' }), me, SY);
    expect(firestore.batches[0].ops).toEqual([
      ['delete', { path: 'id_card_batch/s1' }],
      logged('removed', { source: 'qr' }),
    ]);
  });
  it('logs a learner who is no longer enrolled with no section', async () => {
    await removeFromIdCardBatch({ studentId: 's1', student: ana, section: null, entry: null }, me, SY);
    expect(firestore.batches[0].ops[1][2]).toMatchObject({ sectionId: '', sectionLabel: '', source: 'before' });
  });
  it('logs a learner whose record is gone by id only', async () => {
    await removeFromIdCardBatch({ studentId: 'gone', student: null, section: null, entry: null }, me, SY);
    expect(firestore.batches[0].ops[1][2]).toMatchObject({ studentId: 'gone', lrn: '', name: '' });
  });
  it('clears in batches of at most 250 learners (2 operations each), logging each', async () => {
    await clearIdCardBatch(learners(501).map((s) => item(s)), me, SY);
    expect(sizes()).toEqual([500, 500, 2]);
    expect(firestore.batches[2].ops[0]).toEqual(['delete', { path: 'id_card_batch/s500' }]);
    expect(firestore.batches[2].ops[1][2]).toMatchObject({ studentId: 's500', event: 'cleared' });
  });
});

describe('markBatchPrinted', () => {
  it('marks, leaves the batch and Recently approved, and logs the print, in the same write', async () => {
    await markBatchPrinted([item(ana, rizal, { addedBy: 'x@y', ...SEARCH })], me, SY);
    expect(firestore.batches).toHaveLength(1);
    expect(firestore.batches[0].ops).toEqual([
      ['set', { path: 'students/s1' }, mark('111'), { merge: true }],
      ['delete', { path: 'id_card_batch/s1' }],
      ['delete', { path: 'id_card_approved/s1' }],
      logged('printed', SEARCH),
    ]);
  });
  it('splits 300 learners into 125, 125 and 50 learners (4 operations each)', async () => {
    await markBatchPrinted(learners(300).map((s) => item(s)), me, SY);
    expect(sizes()).toEqual([500, 500, 200]);
  });
});

describe('Recently approved dismissals: unchanged', () => {
  it('dismisses learners in batches of at most 500 deletes', async () => {
    await dismissApproved(Array.from({ length: 501 }, (_, i) => `s${i}`));
    expect(sizes()).toEqual([500, 1]);
  });
  it('writes nothing for an empty selection', async () => {
    await addApprovedToBatch([], me, SY);
    await clearIdCardBatch([], me, SY);
    await markBatchPrinted([], me, SY);
    await dismissApproved([]);
    expect(firestore.batches).toHaveLength(0);
  });
});
