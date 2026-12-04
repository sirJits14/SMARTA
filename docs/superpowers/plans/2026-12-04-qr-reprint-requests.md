# QR reprint requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Class advisers ask, from the Parent App Class tab, for a reprint of a learner's official QR card (Lost or Damaged); an administrator approves it into the SIMS Saved batch or declines it; printing the batch closes the request and tells the adviser it is ready.

**Architecture:** A new `qr_reprint_requests` collection, written only by Functions (copying the proven `temp_pass_requests` pattern: per-adviser and per-learner lock documents, equality-only queries). Adviser calls are `schoolCall`s; SIMS calls are `adminCall`s. Approval writes `id_card_batch/{studentId}` server-side. Printing is detected in the existing `onStudentWritten` trigger when `students/{id}.idCard.printedAt` changes (SIMS `markBatchPrinted` and By-section printing both write it).

**Tech Stack:** Firebase Functions v2 (Node 22), Firestore rules + emulator, Vitest, React 19 (SIMS and Parent App).

**Spec:** [docs/superpowers/specs/2026-12-04-qr-reprint-and-adviser-slip-design.md](../specs/2026-12-04-qr-reprint-and-adviser-slip-design.md) — Part 1.

## Global Constraints

- The printed card is the existing official ID card output (QR = LRN, name, LRN; up to 80 per A4). No print layout changes.
- Eligible learner: enrolled in the adviser's section for the current open school year, `status` active, has an LRN, official card printed for the current LRN (`isOfficialCardPrinted`), no other open (pending or approved) request.
- Reason required: `lost` or `damaged`. Note optional, ≤ 500 characters (cleaned with `cleanPassText`). Decline reason 1–300 characters.
- Lifecycle: `pending → approved → printed`; `pending|approved → declined`; `pending → withdrawn` (adviser).
- Approvers: administrators only (`adminCall`; `id_card_batch` stays `isAdmin()` in rules).
- At most 40 open requests per adviser per school year.
- Adviser inbox notices: ready ("QR card for {name} is ready for pick-up at {place}." / "…is ready for pick-up.") and declined.
- `qr_reprint_requests` and `qr_reprint_locks` are closed to every client.
- Worktree setup as in memory `worktree-node-modules-junctions`; never `npm install` inside the worktree.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

| File | Responsibility |
|---|---|
| `shared/qrReprints.js` (+ `.test.js`) | Constants, eligibility blocker, adviser notices |
| `functions/src/handlers/qrReprints.js` | All six callables and `closePrintedQrReprints` |
| `functions/src/callable.js` | `LIMITS.qrReprintRequest` |
| `functions/index.js` | Callable exports; `onStudentWritten` calls `closePrintedQrReprints` |
| `firestore.rules`, `firestore.indexes.json` | Closed collections; list indexes |
| `tests/rules/qrReprints.test.js` | Rules test |
| `functions/test/emulator/qrReprints.test.js` | Emulator tests |
| `parent/src/lib/qrReprints.js` (+ `.test.js`) | Picks → items, blocker text, status labels |
| `parent/src/hooks/useQrReprints.js` | Load one class's list and requests |
| `parent/src/screens/school/QrReprintSheet.jsx` (+ `.test.js`) | Adviser sheet |
| `parent/src/screens/school/ClassActions.jsx`, `ClassTab.jsx`, `parent/src/lib/school.js`, `parent/src/strings.js` | Button, wiring, inbox route, strings |
| `src/data/qrReprints.js` | SIMS callable wrappers |
| `src/pages/idCards/QrRequestsTab.jsx` (+ `.test.js`) | SIMS "QR requests" tab |
| `src/pages/IDCardsPage.jsx` | Adds the tab for administrators |

---

### Task 1: Shared rules for QR reprint requests

**Files:**
- Create: `shared/qrReprints.js`, `shared/qrReprints.test.js`

**Interfaces:**
- Consumes: `isOfficialCardPrinted(student)` (`shared/tempPass.js`), `cleanPassText` (`shared/tempPassRequests.js`).
- Produces: `QR_REPRINT_REASONS = ['lost','damaged']`, `QR_LIST_STATUSES = ['pending','approved','printed','declined']`, `MAX_OPEN_QR_REPRINTS = 40`, `QR_NOTE_MAX = 500`, `QR_DECLINE_MAX = 300`, `cleanQrText(value, max)`, `qrReprintBlocker({ student, enrollment, sectionId, schoolYear, openRequest }) → null | 'not-in-class' | 'inactive' | 'no-lrn' | 'not-printed' | 'already-requested'`, `qrReadyNotice({ name, place }) → { title, body }`, `qrDeclinedNotice({ name, reason }) → { title, body }`.

- [ ] **Step 1: Write the failing test** — `shared/qrReprints.test.js`

```js
import { describe, expect, it } from 'vitest';
import { qrReprintBlocker, qrReadyNotice, qrDeclinedNotice, QR_REPRINT_REASONS, MAX_OPEN_QR_REPRINTS } from './qrReprints.js';

const year = '2026-2027';
const printed = { lrn: '100000000001', status: 'active', idCard: { printedAt: 1, lrn: '100000000001' } };
const enrollment = { status: 'enrolled', sectionId: 'SEC1', schoolYear: year };
const blocker = (over = {}) => qrReprintBlocker({ student: printed, enrollment, sectionId: 'SEC1', schoolYear: year, openRequest: false, ...over });

describe('qrReprintBlocker', () => {
  it('allows a learner of the class whose card was printed for the current LRN', () => {
    expect(blocker()).toBeNull();
  });
  it('refuses a learner outside the class or year', () => {
    expect(blocker({ enrollment: { ...enrollment, sectionId: 'SEC2' } })).toBe('not-in-class');
    expect(blocker({ enrollment: { ...enrollment, schoolYear: '2025-2026' } })).toBe('not-in-class');
    expect(blocker({ student: undefined })).toBe('not-in-class');
  });
  it('refuses an inactive learner or one with no LRN', () => {
    expect(blocker({ student: { ...printed, status: 'dropped' } })).toBe('inactive');
    expect(blocker({ student: { ...printed, lrn: ' ' } })).toBe('no-lrn');
  });
  it('refuses a learner whose card was never printed, or printed for an old LRN', () => {
    expect(blocker({ student: { ...printed, idCard: undefined } })).toBe('not-printed');
    expect(blocker({ student: { ...printed, idCard: { printedAt: 1, lrn: '999' } } })).toBe('not-printed');
  });
  it('refuses a learner who already has an open request', () => {
    expect(blocker({ openRequest: true })).toBe('already-requested');
  });
});

describe('notices', () => {
  it('names the pick-up place when there is one', () => {
    expect(qrReadyNotice({ name: 'Ana Cruz', place: ' the Guidance Office ' }))
      .toEqual({ title: 'QR card ready', body: 'QR card for Ana Cruz is ready for pick-up at the Guidance Office.' });
    expect(qrReadyNotice({ name: 'Ana Cruz', place: '' }).body).toBe('QR card for Ana Cruz is ready for pick-up.');
  });
  it('gives the decline reason', () => {
    expect(qrDeclinedNotice({ name: 'Ana Cruz', reason: 'Card found' })).toEqual({ title: 'QR reprint request declined', body: 'Ana Cruz: Card found' });
  });
  it('fixes the reasons and the open limit', () => {
    expect(QR_REPRINT_REASONS).toEqual(['lost', 'damaged']);
    expect(MAX_OPEN_QR_REPRINTS).toBe(40);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run shared/qrReprints.test.js`
Expected: FAIL — cannot find `./qrReprints.js`.

- [ ] **Step 3: Write the implementation** — `shared/qrReprints.js`

```js
// Adviser requests to reprint a learner's official QR card (spec 2026-12-04 Part 1). Functions,
// SIMS and the Parent App import this file so they agree on who can be requested and how notices read.
import { isOfficialCardPrinted } from './tempPass.js';
import { cleanPassText } from './tempPassRequests.js';

export const QR_REPRINT_REASONS = ['lost', 'damaged'];
export const QR_LIST_STATUSES = ['pending', 'approved', 'printed', 'declined'];
export const MAX_OPEN_QR_REPRINTS = 40;
export const QR_NOTE_MAX = 500;
export const QR_DECLINE_MAX = 300;
export const cleanQrText = cleanPassText;

// The reason a learner cannot be requested, or null. Only a learner whose card was printed for the
// current LRN can be: anyone else is still waiting for a first card in the normal queue.
export function qrReprintBlocker({ student, enrollment, sectionId, schoolYear, openRequest }) {
  if (!student || !enrollment || enrollment.status !== 'enrolled' || enrollment.sectionId !== sectionId
      || enrollment.schoolYear !== schoolYear) return 'not-in-class';
  if ((student.status ?? 'active') !== 'active') return 'inactive';
  if (!String(student.lrn ?? '').trim()) return 'no-lrn';
  if (!isOfficialCardPrinted(student)) return 'not-printed';
  if (openRequest) return 'already-requested';
  return null;
}

export function qrReadyNotice({ name, place }) {
  const where = String(place ?? '').trim();
  return {
    title: 'QR card ready',
    body: where ? `QR card for ${name} is ready for pick-up at ${where}.` : `QR card for ${name} is ready for pick-up.`,
  };
}

export const qrDeclinedNotice = ({ name, reason }) => ({ title: 'QR reprint request declined', body: `${name}: ${reason}` });
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npx vitest run shared/qrReprints.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/qrReprints.js shared/qrReprints.test.js
git commit -m "Add shared rules for QR reprint requests"
```

---

### Task 2: Adviser callables, rules and limits

**Files:**
- Create: `functions/src/handlers/qrReprints.js`, `functions/test/emulator/qrReprints.test.js`, `tests/rules/qrReprints.test.js`
- Modify: `functions/src/callable.js` (LIMITS), `functions/index.js`, `firestore.rules` (after line 393)

**Interfaces:**
- Consumes: Task 1 exports; `loadSchoolActor`, `inboxRef` (`schoolAccess.js`); `isSectionAdviser`; `fullName` (`functions/src/lib/format.js`).
- Produces (callables):
  - `requestQrReprintsFn({ sectionId, items: [{ studentId, reason }], note })` → `{ created: [{ requestId, studentId }], skipped: [{ studentId, reason: blocker }] }`
  - `withdrawQrReprintFn({ requestId })` → `{ ok: true }`
  - `getQrReprintRequestsFn({ sectionId })` → `{ learners: [{ studentId, displayName, blocker }], requests: [{ id, studentId, displayName, reason, note, status, declineReason, createdAt, decidedAt }] }`
  - Request document: `{ studentId, sectionId, sectionName, gradeLevel, schoolYear, reason, note, status, open, displayName, lrn, requestedByUid, requestedByName, requestedByEmail, createdAt }` plus later `approvedBy, approvedAt, decidedBy, decidedAt, declineReason, printedBy`.

- [ ] **Step 1: Write the failing emulator test** — `functions/test/emulator/qrReprints.test.js`

```js
import { beforeEach, describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { db, clearAll, seedSchool } from './helpers.js';
import { requestQrReprints, withdrawQrReprint, getQrReprintRequests } from '../../src/handlers/qrReprints.js';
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
  it('skips a learner whose card was never printed, and one already requested', async () => {
    await ask([item('S3')]);
    const { created, skipped } = await ask([item('S4'), item('S3')]);
    expect(created).toEqual([]);
    expect(skipped).toEqual([{ studentId: 'S4', reason: 'not-printed' }, { studentId: 'S3', reason: 'already-requested' }]);
  });
  it('refuses another class, a missing reason and more than 40 open requests', async () => {
    await expect(requestQrReprints(school('adv2'), { sectionId: 'SEC1', items: [item('S1')] })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(ask([{ studentId: 'S1', reason: 'new' }])).rejects.toMatchObject({ code: 'invalid-argument' });
    const batch = db().batch();
    for (let i = 0; i < 40; i += 1) batch.set(db().collection('qr_reprint_requests').doc(), { requestedByUid: 'adv', open: true, schoolYear: year, status: 'pending' });
    await batch.commit();
    await expect(ask([item('S1')])).rejects.toMatchObject({ code: 'resource-exhausted' });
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
    expect(learners.map((l) => [l.studentId, l.blocker])).toEqual([['S1', 'already-requested'], ['S3', null], ['S4', 'not-printed']]);
    expect(requests).toEqual([expect.objectContaining({ studentId: 'S1', reason: 'lost', status: 'pending', declineReason: '' })]);
  });
});
```

Note: learners sort by last then first name: `Cruz, Ana` (S1) before `Test, S3` and `Test, S4`.

- [ ] **Step 2: Run it to verify it fails**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/qrReprints.test.js"`
Expected: FAIL — cannot find `../../src/handlers/qrReprints.js`.

- [ ] **Step 3: Add the rate limit** — in `functions/src/callable.js` `LIMITS`, after `tempPassRequest`:

```js
  // Adviser QR reprint request filings (spec 2026-12-04 Part 1).
  qrReprintRequest: { windowMs: 60 * 60 * 1000, max: 60 },
```

- [ ] **Step 4: Write the adviser half of the handler** — `functions/src/handlers/qrReprints.js`

```js
// Adviser requests to reprint a learner's official QR card (spec 2026-12-04 Part 1). Advisers file from
// the Parent App (school calls); administrators approve them into the Saved batch (id_card_batch) or decline
// them in SIMS (admin calls); printing closes them (closePrintedQrReprints, from onStudentWritten).
// qr_reprint_requests is closed to clients; only this file writes it.
import { FieldValue } from 'firebase-admin/firestore';
import { CallableError } from '../errors.js';
import { enforceRateLimit, LIMITS } from '../callable.js';
import { loadSchoolActor, inboxRef } from './schoolAccess.js';
import { currentYear } from './advisorySlips.js';
import { isSectionAdviser } from '../../shared/learnerRequests.js';
import {
  MAX_OPEN_QR_REPRINTS, QR_DECLINE_MAX, QR_LIST_STATUSES, QR_NOTE_MAX, QR_REPRINT_REASONS, cleanQrText, qrDeclinedNotice, qrReadyNotice,
  qrReprintBlocker,
} from '../../shared/qrReprints.js';
import { fullName } from '../lib/format.js';

const fail = (code, message) => { throw new CallableError(code, message); };
const identifier = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const millis = (value) => (value?.toMillis ? value.toMillis() : null);
const clock = (deps) => (deps.now || (() => new Date()))();
const requestsOf = (db) => db.collection('qr_reprint_requests');
const batchRef = (db, studentId) => db.doc(`id_card_batch/${studentId}`);
const auditRow = (actorUid, actorType, action, targetId, details) => ({ action, actorType, actorUid, targetType: 'qr_reprint_request',
  targetId, details, at: FieldValue.serverTimestamp() });
const audit = (db, tx, ...row) => tx.set(db.collection('audit_log').doc(), auditRow(...row));
const notify = (db, tx, request, requestId, status, notice) => tx.set(inboxRef(db, request.requestedByUid, `qrReprint:${requestId}`),
  { type: 'qr_reprint_request', requestId, status, ...notice, createdAt: FieldValue.serverTimestamp() });

const FULL = `You already have ${MAX_OPEN_QR_REPRINTS} QR reprint requests open. Wait for some to be printed.`;
const ADVISER_LIST = 50;
const ADMIN_LIST = 200;
const READ_BATCH = 100;

// Server-only lock documents serialize filings, exactly as temp_pass_request_locks do (see the comment on
// lockRef in tempPassRequests.js): the open-request queries run after both lock reads, so the 40-open
// limit and one open request per learner hold under concurrent calls.
const lockRef = (db, key) => db.doc(`qr_reprint_locks/${key}`);
// Equality filters only: no composite index.
const learnerOpen = (db, studentId, schoolYear) => requestsOf(db).where('studentId', '==', studentId)
  .where('open', '==', true).where('schoolYear', '==', schoolYear).limit(1);
const adviserOpen = (db, uid, schoolYear) => requestsOf(db).where('requestedByUid', '==', uid)
  .where('open', '==', true).where('schoolYear', '==', schoolYear).select().limit(MAX_OPEN_QR_REPRINTS + 1);

function requireAdviser(actor, sectionId) {
  if (actor.ended) fail('failed-precondition', 'This school year has ended.');
  if (!isSectionAdviser(actor, sectionId)) fail('permission-denied', "Only this class's adviser can request QR reprints.");
}

async function currentSection(db, sectionId, schoolYear) {
  const snap = await db.doc(`sections/${sectionId}`).get();
  const section = snap.data();
  if (!section || section.schoolYear !== schoolYear || !Number.isInteger(section.gradeLevel) || section.gradeLevel < 7 || section.gradeLevel > 12) {
    fail('failed-precondition', 'This section is unavailable for the current school year.');
  }
  return { ...section, id: snap.id };
}

function requestItems(input) {
  const items = input?.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_OPEN_QR_REPRINTS) fail('invalid-argument', 'Choose 1–40 learners.');
  if (!items.every((i) => isPlainObject(i) && identifier(i.studentId) && QR_REPRINT_REASONS.includes(i.reason))) {
    fail('invalid-argument', 'Choose Lost or Damaged for each learner.');
  }
  if (new Set(items.map((i) => i.studentId)).size !== items.length) fail('invalid-argument', 'Choose each learner once.');
  return items.map(({ studentId, reason }) => ({ studentId, reason }));
}

async function readAll(db, refs) {
  const out = [];
  for (let i = 0; i < refs.length; i += READ_BATCH) {
    const chunk = refs.slice(i, i + READ_BATCH);
    if (chunk.length) out.push(...(await db.getAll(...chunk)).map((s) => s.data()));
  }
  return out;
}
const byName = (a, b) => (a.lastName || '').localeCompare(b.lastName || '') || (a.firstName || '').localeCompare(b.firstName || '');

export async function requestQrReprints(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.sectionId)) fail('invalid-argument', 'Choose a class.');
  const actor = await loadSchoolActor(deps);
  requireAdviser(actor, input.sectionId);
  const items = requestItems(input);
  if (input.note !== undefined && input.note !== null && typeof input.note !== 'string') fail('invalid-argument', 'Check the note and try again.');
  const note = cleanQrText(input.note, QR_NOTE_MAX);
  await enforceRateLimit(db, uid, 'qrReprintRequest', LIMITS.qrReprintRequest, clock(deps).getTime());
  const { schoolYear } = actor;
  const section = await currentSection(db, input.sectionId, schoolYear);
  if ((await adviserOpen(db, uid, schoolYear).get()).size + items.length > MAX_OPEN_QR_REPRINTS) fail('resource-exhausted', FULL);

  const created = []; const skipped = [];
  for (const { studentId, reason } of items) {
    const result = await db.runTransaction(async (tx) => {
      const adviserLock = lockRef(db, `adviser_${uid}`);
      const learnerLock = lockRef(db, `student_${studentId}`);
      await tx.get(adviserLock);
      await tx.get(learnerLock);
      const now = await loadSchoolActor(deps, tx);
      const [student, enrollment, waiting, mine] = await Promise.all([
        tx.get(db.doc(`students/${studentId}`)), tx.get(db.doc(`enrollments/${studentId}_${schoolYear}`)),
        learnerOpen(db, studentId, schoolYear).get(), adviserOpen(db, uid, schoolYear).get(),
      ]);
      if (now.schoolYear !== schoolYear) fail('failed-precondition', 'The school year changed. Try again.');
      requireAdviser(now, section.id);
      const blocker = qrReprintBlocker({ student: student.data(), enrollment: enrollment.data(), sectionId: section.id, schoolYear, openRequest: !waiting.empty });
      if (blocker) return { skip: blocker };
      if (mine.size >= MAX_OPEN_QR_REPRINTS) fail('resource-exhausted', FULL);
      // Reads end here.
      const at = FieldValue.serverTimestamp();
      tx.set(adviserLock, { at });
      tx.set(learnerLock, { at });
      const ref = requestsOf(db).doc();
      tx.set(ref, { studentId, sectionId: section.id, sectionName: section.name || '', gradeLevel: section.gradeLevel, schoolYear, reason, note,
        status: 'pending', open: true, displayName: fullName(student.data()), lrn: student.data().lrn, requestedByUid: uid,
        requestedByName: actor.displayName, requestedByEmail: actor.email, createdAt: at });
      audit(db, tx, actor.email, 'adviser', 'qrReprint.created', ref.id, { studentId, sectionId: section.id, gradeLevel: section.gradeLevel, reason });
      return { requestId: ref.id };
    });
    if (result.requestId) created.push({ requestId: result.requestId, studentId }); else skipped.push({ studentId, reason: result.skip });
  }
  return { created, skipped };
}

export async function withdrawQrReprint(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.requestId)) fail('invalid-argument', 'Choose a request.');
  const ref = requestsOf(db).doc(input.requestId);
  return db.runTransaction(async (tx) => {
    const actor = await loadSchoolActor(deps, tx);
    const request = (await tx.get(ref)).data();
    if (!request || request.requestedByUid !== uid) fail('not-found', 'Request not found.');
    if (request.status !== 'pending') fail('failed-precondition', 'This request was already handled.');
    tx.update(ref, { status: 'withdrawn', open: false, decidedAt: FieldValue.serverTimestamp() });
    audit(db, tx, actor.email, 'adviser', 'qrReprint.withdrawn', ref.id, { studentId: request.studentId, sectionId: request.sectionId });
    return { ok: true };
  });
}

export async function getQrReprintRequests(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.sectionId)) fail('invalid-argument', 'Choose a class.');
  const actor = await loadSchoolActor(deps);
  requireAdviser(actor, input.sectionId);
  const { schoolYear } = actor;
  const [enrolled, mine] = await Promise.all([
    db.collection('enrollments').where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).where('status', '==', 'enrolled').get(),
    requestsOf(db).where('requestedByUid', '==', uid).where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).get(),
  ]);
  const rows = enrolled.docs.map((d) => d.data()).filter((e) => identifier(e.studentId));
  const ids = rows.map((e) => e.studentId);
  const [students, open] = await Promise.all([
    readAll(db, ids.map((id) => db.doc(`students/${id}`))),
    Promise.all(ids.map((id) => learnerOpen(db, id, schoolYear).get())),
  ]);
  const learners = rows.map((enrollment, i) => ({ studentId: ids[i], student: students[i], enrollment, openRequest: !open[i].empty }))
    .filter((l) => l.student)
    .sort((a, b) => byName(a.student, b.student))
    .map(({ studentId, student, enrollment, openRequest }) => ({
      studentId, displayName: fullName(student),
      blocker: qrReprintBlocker({ student, enrollment, sectionId: input.sectionId, schoolYear, openRequest }),
    }));
  // Every open request is returned so it can be followed (and withdrawn while pending); the newest closed
  // ones fill the list up to ADVISER_LIST rows.
  const newest = mine.docs.sort((a, b) => (millis(b.data().createdAt) ?? 0) - (millis(a.data().createdAt) ?? 0));
  const isOpen = (d) => d.data().open === true;
  const history = new Set(newest.filter((d) => !isOpen(d)).slice(0, Math.max(0, ADVISER_LIST - newest.filter(isOpen).length)));
  const requests = newest.filter((d) => isOpen(d) || history.has(d)).map((d) => {
    const r = d.data();
    return { id: d.id, studentId: r.studentId || '', displayName: r.displayName || '', reason: r.reason || '', note: r.note || '', status: r.status,
      declineReason: r.status === 'declined' ? r.declineReason || '' : '', createdAt: millis(r.createdAt), decidedAt: millis(r.decidedAt) };
  });
  return { learners, requests };
}
```

(The admin half and `closePrintedQrReprints` are added in Tasks 3 and 4; the imports `currentYear`, `batchRef`, `QR_DECLINE_MAX`, `QR_LIST_STATUSES`, `qrDeclinedNotice`, `qrReadyNotice`, `notify` and `ADMIN_LIST` are used there.)

- [ ] **Step 5: Wire the adviser callables** — in `functions/index.js` add after the `tempPassRequests.js` import (Tasks 3 and 4 extend this import list):

```js
import { requestQrReprints, withdrawQrReprint, getQrReprintRequests } from './src/handlers/qrReprints.js';
```

and after `export const declineTempPassRequestFn = …`:

```js
// Adviser requests to reprint official QR cards (spec 2026-12-04): advisers file from the Parent App;
// administrators approve them into the Saved batch or decline them in SIMS.
export const requestQrReprintsFn = schoolCall(requestQrReprints);
export const withdrawQrReprintFn = schoolCall(withdrawQrReprint);
export const getQrReprintRequestsFn = schoolCall(getQrReprintRequests);
```

- [ ] **Step 6: Close the collections in rules** — in `firestore.rules`, after `match /temp_pass_request_locks/{id} { allow read, write: if false; }`:

```
    match /qr_reprint_requests/{id} { allow read, write: if false; }
    match /qr_reprint_locks/{id} { allow read, write: if false; }
```

- [ ] **Step 7: Write the rules test** — `tests/rules/qrReprints.test.js`

```js
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { setup, seed, seedBaseline, as, anon, denied, STAFF, JHS, KIOSK, GUARDIAN_A, ANON } from './helpers.js';

// QR reprint requests (spec 2026-12-04): only Functions read or write them and their locks.
let env;
beforeAll(async () => { env = await setup(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore(); await seedBaseline(env);
  await seed(env, async (db) => {
    await db.doc('users/jhs@bnhs.edu').set({ name: 'JHS', role: 'jhs_coord', gradeLevel: null, disabled: false });
    await db.doc('qr_reprint_requests/r1').set({ studentId: 'S1', sectionId: 'SEC1', schoolYear: '2026-2027', status: 'pending', open: true, requestedByUid: 'gA' });
    await db.doc('qr_reprint_locks/student_S1').set({ at: new Date() });
  });
});

describe.each([['administrator', STAFF], ['coordinator', JHS], ['adviser who filed it', GUARDIAN_A], ['kiosk', KIOSK], ['anonymous sign-in', ANON], ['signed-out user', null]])(
  'QR reprint requests are closed to the %s', (_label, who) => {
    const client = () => (who ? as(env, who) : anon(env));
    it('no get, list, create, update or delete', async () => {
      const db = client();
      await denied(db.doc('qr_reprint_requests/r1').get());
      await denied(db.collection('qr_reprint_requests').get());
      await denied(db.doc('qr_reprint_requests/r1').update({ status: 'approved' }));
      await denied(db.doc('qr_reprint_requests/new').set({ studentId: 'S1', status: 'pending' }));
      await denied(db.doc('qr_reprint_requests/r1').delete());
      await denied(db.doc('qr_reprint_locks/student_S1').get());
      await denied(db.doc('qr_reprint_locks/student_S1').set({ at: new Date() }));
    });
  });
```

- [ ] **Step 8: Run the tests**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/qrReprints.test.js"`
Expected: PASS.
Run: `npx firebase emulators:exec --only firestore "npx vitest run -c vitest.rules.config.js tests/rules/qrReprints.test.js tests/rules/idCardBatch.test.js"`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add functions/src/handlers/qrReprints.js functions/src/callable.js functions/index.js functions/test/emulator/qrReprints.test.js firestore.rules tests/rules/qrReprints.test.js
git commit -m "Let class advisers request QR card reprints"
```

---

### Task 3: Administrator callables (list, approve, decline)

**Files:**
- Modify: `functions/src/handlers/qrReprints.js` (append), `functions/index.js`, `firestore.indexes.json`, `functions/test/emulator/qrReprints.test.js` (append)

**Interfaces:**
- Produces (admin callables, `adminCall`):
  - `listQrReprintRequestsFn({ status })` → `{ requests: [{ id, studentId, displayName, lrn, sectionId, sectionName, gradeLevel, reason, note, requestedByName, createdAt, status, declineReason, blocker, inBatch }], truncated }`. `pending`/`approved` oldest first; `printed`/`declined` newest first; at most 200.
  - `approveQrReprintFn({ requestId })` → `{ ok: true }`: pending → approved and `id_card_batch/{studentId} = { addedAt, addedBy, requestId }`; also re-adds an approved request whose learner is not in the batch.
  - `declineQrReprintFn({ requestId, reason })` → `{ ok: true }`: pending or approved → declined; removes the batch entry only if it carries this `requestId`.

- [ ] **Step 1: Append the failing tests** — add to `functions/test/emulator/qrReprints.test.js` (extend its imports with `listQrReprintRequests, approveQrReprint, declineQrReprint` from the handler and `inboxRef` from `../../src/handlers/schoolAccess.js`):

```js
const admin = () => ({ db: db(), now: () => NOW, uid: 'admin', email: 'admin@x.test' });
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
    expect((await db().doc('id_card_batch/S1').get()).data()).toEqual({ addedAt: expect.any(Timestamp), addedBy: 'admin@x.test', requestId: id });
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
  it('needs a reason and refuses a closed request', async () => {
    const id = await filed();
    await expect(declineQrReprint(admin(), { requestId: id, reason: ' ' })).rejects.toMatchObject({ code: 'invalid-argument' });
    await withdrawQrReprint(school(), { requestId: id });
    await expect(declineQrReprint(admin(), { requestId: id, reason: 'Late' })).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/qrReprints.test.js"`
Expected: FAIL — `listQrReprintRequests` is not exported.

- [ ] **Step 3: Append the admin half** — at the end of `functions/src/handlers/qrReprints.js`:

```js
// ---- Administrators (adminCall): approve into the Saved batch or decline. ----

const requestId = (input) => {
  if (!identifier(input?.requestId)) fail('invalid-argument', 'Choose a request.');
  return input.requestId;
};

export async function listQrReprintRequests(deps, input) {
  const { db } = deps;
  const status = input?.status ?? 'pending';
  if (!QR_LIST_STATUSES.includes(status)) fail('invalid-argument', 'Choose waiting, approved, printed or declined requests.');
  const { schoolYear } = await currentYear(db);
  const open = status === 'pending' || status === 'approved';
  // Composite indexes: (status, schoolYear, createdAt) both directions.
  const snap = await requestsOf(db).where('status', '==', status).where('schoolYear', '==', schoolYear)
    .orderBy('createdAt', open ? 'asc' : 'desc').limit(ADMIN_LIST + 1).get();
  const truncated = snap.size > ADMIN_LIST;
  const docs = snap.docs.slice(0, ADMIN_LIST);
  const ids = [...new Set(docs.map((d) => d.data().studentId).filter(identifier))];
  const [students, enrollments, batch] = await Promise.all([
    readAll(db, ids.map((id) => db.doc(`students/${id}`))),
    open ? readAll(db, ids.map((id) => db.doc(`enrollments/${id}_${schoolYear}`))) : [],
    open ? readAll(db, ids.map((id) => batchRef(db, id))) : [],
  ]);
  const at = (list) => new Map(ids.map((id, i) => [id, list[i]]));
  const [studentOf, enrollmentOf, batchOf] = [at(students), at(enrollments), at(batch)];
  const requests = docs.map((d) => {
    const r = d.data();
    const student = studentOf.get(r.studentId);
    return {
      id: d.id, studentId: r.studentId || '', displayName: r.displayName || '', lrn: student?.lrn || r.lrn || '', sectionId: r.sectionId || '',
      sectionName: r.sectionName || '', gradeLevel: r.gradeLevel, reason: r.reason || '', note: r.note || '', requestedByName: r.requestedByName || '',
      createdAt: millis(r.createdAt), status: r.status, declineReason: r.status === 'declined' ? r.declineReason || '' : '',
      // An open request that can no longer be met: SIMS suggests declining it.
      blocker: open ? qrReprintBlocker({ student, enrollment: enrollmentOf.get(r.studentId), sectionId: r.sectionId, schoolYear, openRequest: false }) : null,
      inBatch: open && Boolean(batchOf.get(r.studentId)),
    };
  });
  return { requests, truncated };
}

export async function approveQrReprint(deps, input) {
  const { db, email } = deps;
  const id = requestId(input);
  const { schoolYear, ended } = await currentYear(db);
  if (ended) fail('failed-precondition', `The ${schoolYear} school year has ended.`);
  const ref = requestsOf(db).doc(id);
  return db.runTransaction(async (tx) => {
    const request = (await tx.get(ref)).data();
    if (!request || request.schoolYear !== schoolYear || !identifier(request.studentId)) fail('not-found', 'Request not found.');
    if (request.status !== 'pending' && request.status !== 'approved') fail('failed-precondition', 'This request was already handled.');
    const [student, enrollment, entry] = await Promise.all([
      tx.get(db.doc(`students/${request.studentId}`)), tx.get(db.doc(`enrollments/${request.studentId}_${schoolYear}`)), tx.get(batchRef(db, request.studentId)),
    ]);
    if (request.status === 'approved' && entry.exists) fail('failed-precondition', 'This learner is already in the Saved batch.');
    if (qrReprintBlocker({ student: student.data(), enrollment: enrollment.data(), sectionId: request.sectionId, schoolYear, openRequest: false })) {
      fail('failed-precondition', 'This request can no longer be met. Decline it instead.');
    }
    // Reads end here.
    const at = FieldValue.serverTimestamp();
    if (request.status === 'pending') tx.update(ref, { status: 'approved', approvedBy: email, approvedAt: at });
    tx.set(batchRef(db, request.studentId), { addedAt: at, addedBy: email, requestId: id });
    audit(db, tx, email, 'staff', request.status === 'pending' ? 'qrReprint.approved' : 'qrReprint.readded', id,
      { studentId: request.studentId, sectionId: request.sectionId, gradeLevel: request.gradeLevel });
    return { ok: true };
  });
}

export async function declineQrReprint(deps, input) {
  const { db, email } = deps;
  const id = requestId(input);
  const reason = typeof input.reason === 'string' ? cleanQrText(input.reason, QR_DECLINE_MAX) : '';
  if (!reason) fail('invalid-argument', `Tell the adviser why. Enter a reason of 1–${QR_DECLINE_MAX} characters.`);
  const ref = requestsOf(db).doc(id);
  return db.runTransaction(async (tx) => {
    const request = (await tx.get(ref)).data();
    if (!request || !identifier(request.studentId)) fail('not-found', 'Request not found.');
    if (request.status !== 'pending' && request.status !== 'approved') fail('failed-precondition', 'This request was already handled.');
    const entry = (await tx.get(batchRef(db, request.studentId))).data();
    // Reads end here.
    tx.update(ref, { status: 'declined', open: false, declineReason: reason, decidedBy: email, decidedAt: FieldValue.serverTimestamp() });
    if (entry?.requestId === id) tx.delete(batchRef(db, request.studentId));
    notify(db, tx, request, id, 'declined', qrDeclinedNotice({ name: request.displayName || '', reason }));
    audit(db, tx, email, 'staff', 'qrReprint.declined', id, { studentId: request.studentId, sectionId: request.sectionId, gradeLevel: request.gradeLevel });
    return { ok: true };
  });
}
```

- [ ] **Step 4: Wire the admin callables** — in `functions/index.js`, after `getQrReprintRequestsFn`:

```js
export const listQrReprintRequestsFn = adminCall(listQrReprintRequests);
export const approveQrReprintFn = adminCall(approveQrReprint);
export const declineQrReprintFn = adminCall(declineQrReprint);
```

and extend the `qrReprints.js` import to `import { requestQrReprints, withdrawQrReprint, getQrReprintRequests, listQrReprintRequests, approveQrReprint, declineQrReprint } from './src/handlers/qrReprints.js';`.

- [ ] **Step 5: Add the list indexes** — in `firestore.indexes.json`, after the last `temp_pass_requests` index (add a comma after it):

```json
    { "collectionGroup": "qr_reprint_requests", "queryScope": "COLLECTION", "fields": [
      { "fieldPath": "status", "order": "ASCENDING" }, { "fieldPath": "schoolYear", "order": "ASCENDING" }, { "fieldPath": "createdAt", "order": "ASCENDING" } ] },
    { "collectionGroup": "qr_reprint_requests", "queryScope": "COLLECTION", "fields": [
      { "fieldPath": "status", "order": "ASCENDING" }, { "fieldPath": "schoolYear", "order": "ASCENDING" }, { "fieldPath": "createdAt", "order": "DESCENDING" } ] }
```

Check: `node -e "JSON.parse(require('fs').readFileSync('firestore.indexes.json','utf8'))"` prints nothing.

- [ ] **Step 6: Run the tests**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/qrReprints.test.js"`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add functions/src/handlers/qrReprints.js functions/index.js firestore.indexes.json functions/test/emulator/qrReprints.test.js
git commit -m "Let administrators approve QR reprint requests into the Saved batch or decline them"
```

---

### Task 4: Close requests when the card is printed

**Files:**
- Modify: `functions/src/handlers/qrReprints.js` (append), `functions/index.js` (`onStudentWritten`), `functions/test/emulator/qrReprints.test.js` (append)

**Interfaces:**
- Produces: `closePrintedQrReprints(db, studentId, before, after) → number` (requests closed). Called with the plain `data()` of the student before and after the write.

- [ ] **Step 1: Append the failing tests** (import `closePrintedQrReprints`):

```js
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
  it('leaves a waiting (not yet approved) request alone', async () => {
    const id = await filed();
    const before = await student();
    expect(await closePrintedQrReprints(db(), 'S1', before, { ...before, idCard: printedAt(7000) })).toBe(0);
    expect((await request(id)).status).toBe('pending');
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/qrReprints.test.js"`
Expected: FAIL — `closePrintedQrReprints` is not exported.

- [ ] **Step 3: Append the handler** — end of `functions/src/handlers/qrReprints.js`:

```js
// ---- Printing (onStudentWritten): SIMS writes students/{id}.idCard.printedAt when a card prints, from the
// Saved batch or By section. A new print for the current LRN closes the learner's approved requests. ----

const printedMillis = (student) => millis(student?.idCard?.printedAt);

export async function closePrintedQrReprints(db, studentId, before, after) {
  const printed = printedMillis(after);
  if (printed === null || printed === printedMillis(before) || after.idCard.lrn !== after.lrn) return 0;
  const approved = await requestsOf(db).where('studentId', '==', studentId).where('status', '==', 'approved').get();
  let closed = 0;
  for (const doc of approved.docs) {
    const done = await db.runTransaction(async (tx) => {
      const [request, settings] = await Promise.all([tx.get(doc.ref), tx.get(db.doc('settings/app'))]);
      const r = request.data();
      // A retried trigger finds it printed already and sends nothing twice.
      if (r?.status !== 'approved') return false;
      tx.update(doc.ref, { status: 'printed', open: false, printedBy: after.idCard.printedBy || '', decidedAt: FieldValue.serverTimestamp() });
      notify(db, tx, r, doc.id, 'printed', qrReadyNotice({ name: r.displayName || '', place: settings.data()?.passPickupPlace }));
      audit(db, tx, 'system', 'system', 'qrReprint.printed', doc.id, { studentId, sectionId: r.sectionId, gradeLevel: r.gradeLevel });
      return true;
    });
    if (done) closed += 1;
  }
  return closed;
}
```

- [ ] **Step 4: Call it from the trigger** — add `closePrintedQrReprints` to the `qrReprints.js` import in `functions/index.js`, then replace the body of `onStudentWritten` in `functions/index.js` with:

```js
export const onStudentWritten = onDocumentWritten({ document: 'students/{studentId}', retry: true }, async (event) => {
  const { studentId } = event.params;
  await reconcileTempPass(db, studentId);
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  // A newly printed official card closes approved QR reprint requests (spec 2026-12-04).
  await closePrintedQrReprints(db, studentId, before, after);
  if (before?.photo && !event.data?.after?.exists) await deletePhotoFile(bucket(), studentId);
});
```

Update the comment above it: `// The pass is settled first, then printed QR requests, so a Storage failure only leaves the photo delete to retry.`

- [ ] **Step 5: Run the tests**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run --no-file-parallelism test/emulator/qrReprints.test.js test/emulator/tempPasses.test.js"`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add functions/src/handlers/qrReprints.js functions/index.js functions/test/emulator/qrReprints.test.js
git commit -m "Close QR reprint requests and notify advisers when the card prints"
```

---

### Task 5: Parent App — "Request QR reprint"

**Files:**
- Create: `parent/src/lib/qrReprints.js`, `parent/src/lib/qrReprints.test.js`, `parent/src/hooks/useQrReprints.js`, `parent/src/screens/school/QrReprintSheet.jsx`, `parent/src/screens/school/QrReprintSheet.test.js`
- Modify: `parent/src/strings.js`, `parent/src/screens/school/ClassActions.jsx`, `parent/src/screens/school/ClassActions.test.js`, `parent/src/screens/school/ClassTab.jsx`, `parent/src/lib/school.js:35`

**Interfaces:**
- Consumes: `requestQrReprintsFn`, `withdrawQrReprintFn`, `getQrReprintRequestsFn` (Task 2); `QR_REPRINT_REASONS`, `QR_NOTE_MAX`, `MAX_OPEN_QR_REPRINTS` (Task 1).
- Produces: `qrItems(learners, picks)`, `qrUnchosen(learners, picks)`, `pruneQrPicks(picks, learners)`, `qrBlockerText(blocker)`, `QR_STATUS_LABEL`, `QR_REASON_LABEL`; `useQrReprints(sectionId)` → `{ learners, requests, loading, error, refresh }`; `QrReprintSheet({ sectionId, classLabel, onClose })` with named `QrReprintList`, `QrReprintHistory`.

- [ ] **Step 1: Add the strings** — in `parent/src/strings.js`, before the closing `};`:

```js
  qrRequestButton: 'Request QR reprint',
  qrRequestTitle: 'Request QR reprints',
  qrRequestHint: 'For learners whose QR card was printed and is now lost or damaged. The ID office reprints it.',
  qrRequestWhy: 'Lost or damaged?',
  qrRequestChooseOne: 'Choose Lost or Damaged for {n} ticked learner, or untick them.',
  qrRequestChooseMany: 'Choose Lost or Damaged for {n} ticked learners, or untick them.',
  qrRequestApproved: 'Approved',
  qrRequestEmpty: 'No QR reprint requests yet.',
  qrBlockedNotPrinted: 'QR card not printed yet',
  qrBlockedRequested: 'Request already open',
```

- [ ] **Step 2: Write the failing lib test** — `parent/src/lib/qrReprints.test.js`

```js
import { describe, expect, it } from 'vitest';
import S from '../strings.js';
import { qrItems, qrUnchosen, pruneQrPicks, qrBlockerText, QR_STATUS_LABEL } from './qrReprints.js';

const learners = [
  { studentId: 'S1', displayName: 'ABAD, BEN', blocker: null },
  { studentId: 'S2', displayName: 'CRUZ, CARLA', blocker: null },
  { studentId: 'S3', displayName: 'DIZON, DAN', blocker: 'not-printed' },
];

describe('qrItems', () => {
  it('sends only ticked, unblocked learners with Lost or Damaged', () => {
    expect(qrItems(learners, { S1: 'lost', S2: '', S3: 'damaged' })).toEqual([{ studentId: 'S1', reason: 'lost' }]);
  });
  it('counts ticked learners still missing a reason', () => {
    expect(qrUnchosen(learners, { S1: 'lost', S2: '' })).toBe(1);
  });
});

describe('pruneQrPicks', () => {
  it('unticks learners who became blocked or left, and keeps the same object when nothing changes', () => {
    const picks = { S1: 'lost' };
    expect(pruneQrPicks(picks, learners)).toBe(picks);
    expect(pruneQrPicks({ S1: 'lost', S3: 'lost', S9: 'lost' }, learners)).toEqual({ S1: 'lost' });
  });
});

it('labels blockers and statuses', () => {
  expect(qrBlockerText('not-printed')).toBe(S.qrBlockedNotPrinted);
  expect(qrBlockerText('mystery')).toBe(S.passBlockedOther);
  expect(qrBlockerText(null)).toBe('');
  expect(QR_STATUS_LABEL.approved).toBe(S.qrRequestApproved);
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npm --prefix parent test -- src/lib/qrReprints.test.js`
Expected: FAIL — cannot find `./qrReprints.js`.

- [ ] **Step 4: Write the lib** — `parent/src/lib/qrReprints.js`

```js
import S from '../strings.js';
import { MAX_OPEN_QR_REPRINTS, QR_REPRINT_REASONS } from '../../../shared/qrReprints.js';

const BLOCKERS = new Map([
  ['not-printed', S.qrBlockedNotPrinted], ['already-requested', S.qrBlockedRequested], ['no-lrn', S.passBlockedNoLrn],
  ['inactive', S.passBlockedInactive], ['not-in-class', S.passBlockedNotInClass],
]);
export const qrBlockerText = (blocker) => (blocker ? BLOCKERS.get(blocker) || S.passBlockedOther : '');
export const QR_STATUS_LABEL = {
  pending: S.passRequestWaiting, approved: S.qrRequestApproved, printed: S.passRequestPrinted, declined: S.passRequestDeclined, withdrawn: S.passRequestWithdrawn,
};
export const QR_REASON_LABEL = { lost: S.passRequestLost, damaged: S.passRequestDamaged };

// `picks`: studentId -> 'lost' | 'damaged', or '' while ticked without a reason.
export function qrItems(learners, picks) {
  return (learners || [])
    .filter(({ studentId, blocker }) => !blocker && QR_REPRINT_REASONS.includes(picks[studentId]))
    .map(({ studentId }) => ({ studentId, reason: picks[studentId] }))
    .slice(0, MAX_OPEN_QR_REPRINTS);
}

export const qrUnchosen = (learners, picks) => (learners || [])
  .filter(({ studentId, blocker }) => !blocker && Object.hasOwn(picks, studentId) && !QR_REPRINT_REASONS.includes(picks[studentId])).length;

export function pruneQrPicks(picks, learners) {
  const open = new Set(learners.filter((l) => !l.blocker).map((l) => l.studentId));
  const kept = Object.entries(picks).filter(([studentId]) => open.has(studentId));
  return kept.length === Object.keys(picks).length ? picks : Object.fromEntries(kept);
}
```

- [ ] **Step 5: Write the hook** — `parent/src/hooks/useQrReprints.js`

```js
import { useCallback, useEffect, useRef, useState } from 'react';
import { callable } from '../firebase.js';
import { schoolError } from '../lib/school.js';

// One class's learners and the adviser's QR reprint requests. `learners` and `requests` are null until
// the answer for this class arrives; a slower, older answer never replaces a newer one.
export function useQrReprints(sectionId) {
  const [state, setState] = useState({ learners: null, requests: null, loading: true, error: '' });
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    setState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const { data } = await callable('getQrReprintRequestsFn')({ sectionId });
      if (request === sequence.current) setState({ learners: data.learners, requests: data.requests, loading: false, error: '' });
    } catch (e) {
      if (request === sequence.current) setState((current) => ({ ...current, loading: false, error: schoolError(e) }));
    }
  }, [sectionId]);
  useEffect(() => { load(); return () => { ++sequence.current; }; }, [load]);
  return { ...state, refresh: load };
}
```

- [ ] **Step 6: Write the failing sheet test** — `parent/src/screens/school/QrReprintSheet.test.js`

```js
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import { QrReprintList, QrReprintHistory } from './QrReprintSheet.jsx';

vi.mock('../../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

const learners = [
  { studentId: 'S1', displayName: 'ABAD, BEN', blocker: null },
  { studentId: 'S3', displayName: 'DIZON, DAN', blocker: 'not-printed' },
];
const list = (props) => renderToStaticMarkup(createElement(QrReprintList, {
  learners, picks: {}, note: '', busy: false, error: '', onToggle() {}, onChoose() {}, onNote() {}, onSend() {}, onClose() {}, ...props,
}));
const row = (html, name) => html.split('<li').find((part) => part.includes(name)) || '';
const sendButton = (html) => html.match(/<button[^>]*class="p-btn p-btn--solid[^>]*>[^<]*<\/button>/)?.[0] || '';

describe('QrReprintList', () => {
  it('disables a learner whose card was never printed and says why', () => {
    const blocked = row(list(), 'DIZON, DAN');
    expect(blocked).toContain('disabled=""');
    expect(blocked).toContain(S.qrBlockedNotPrinted);
  });
  it('asks Lost or Damaged for every learner and holds Send until each ticked learner has one', () => {
    expect(row(list(), 'ABAD, BEN')).toContain(S.passRequestLost);
    expect(sendButton(list({ picks: { S1: '' } }))).toContain('disabled=""');
    expect(list({ picks: { S1: '' } })).toContain(S.qrRequestChooseOne.replace('{n}', 1));
    expect(sendButton(list({ picks: { S1: 'lost' } }))).not.toContain('disabled=""');
  });
});

describe('QrReprintHistory', () => {
  it('shows statuses, the decline reason, and Withdraw only while waiting', () => {
    const html = renderToStaticMarkup(createElement(QrReprintHistory, { busy: false, onWithdraw() {}, requests: [
      { id: 'r1', displayName: 'ABAD, BEN', reason: 'lost', note: '', status: 'pending', declineReason: '' },
      { id: 'r2', displayName: 'CRUZ, CARLA', reason: 'damaged', note: '', status: 'approved', declineReason: '' },
      { id: 'r3', displayName: 'DIZON, DAN', reason: 'lost', note: '', status: 'declined', declineReason: 'Card found' },
    ] }));
    expect(html).toContain(S.qrRequestApproved);
    expect(html).toContain('Card found');
    expect(html.match(new RegExp(S.passRequestWithdraw, 'g'))).toHaveLength(2); // label + aria-label of the one button
  });
  it('says when there are none', () => {
    expect(renderToStaticMarkup(createElement(QrReprintHistory, { requests: [], busy: false, onWithdraw() {} }))).toContain(S.qrRequestEmpty);
  });
});
```

- [ ] **Step 7: Run it to verify it fails**

Run: `npm --prefix parent test -- src/screens/school/QrReprintSheet.test.js`
Expected: FAIL — cannot find `./QrReprintSheet.jsx`.

- [ ] **Step 8: Write the sheet** — `parent/src/screens/school/QrReprintSheet.jsx`

```jsx
import { useEffect, useRef, useState } from 'react';
import S from '../../strings.js';
import { callable } from '../../firebase.js';
import { schoolError } from '../../lib/school.js';
import { useQrReprints } from '../../hooks/useQrReprints.js';
import { QR_REASON_LABEL, QR_STATUS_LABEL, pruneQrPicks, qrBlockerText, qrItems, qrUnchosen } from '../../lib/qrReprints.js';
import { QR_NOTE_MAX, QR_REPRINT_REASONS } from '../../../../shared/qrReprints.js';
import { Banner, Btn, Spinner } from '../../components/ui.jsx';
import Sheet from '../../components/Sheet.jsx';

export function QrReprintList({ learners, picks, note, busy, error, onToggle, onChoose, onNote, onSend, onClose }) {
  const count = qrItems(learners, picks).length;
  const unchosen = qrUnchosen(learners, picks);
  return (
    <>
      <ul className="pass-list" aria-label={S.passRequestChoose}>
        {learners.map(({ studentId, displayName, blocker }) => {
          const picked = !blocker && Object.hasOwn(picks, studentId);
          const locked = busy || Boolean(blocker);
          return (
            <li key={studentId} className="pass-row">
              <label className="pass-pick">
                <input type="checkbox" checked={picked} disabled={locked} onChange={() => onToggle(studentId)} />
                <span className="photo-row-body">
                  <span className="photo-row-name">{displayName}</span>
                  {blocker && <span className="photo-row-status">{qrBlockerText(blocker)}</span>}
                </span>
              </label>
              {!blocker && (
                <fieldset className="pass-replace" disabled={locked}>
                  <legend><span className="sr-only">{displayName}: </span>{S.qrRequestWhy}</legend>
                  {QR_REPRINT_REASONS.map((reason) => (
                    <label key={reason}>
                      <input type="radio" name={`qr-reason-${studentId}`} value={reason} disabled={locked}
                        checked={picked && picks[studentId] === reason} onChange={() => onChoose(studentId, reason)} />
                      <span>{QR_REASON_LABEL[reason]}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>
      <label className="p-field">
        <span className="p-field-label">{S.passRequestNote}</span>
        <textarea className="p-input" rows={3} maxLength={QR_NOTE_MAX} value={note} disabled={busy} onChange={(e) => onNote(e.target.value)} />
      </label>
      <div className="pass-foot">
        {error && <Banner tone="danger">{error}</Banner>}
        {unchosen > 0 && <Banner tone="warn">{(unchosen === 1 ? S.qrRequestChooseOne : S.qrRequestChooseMany).replace('{n}', unchosen)}</Banner>}
        <Btn variant="ghost" disabled={busy} onClick={onClose}>{S.requestsClose}</Btn>
        <Btn disabled={busy || unchosen > 0 || count === 0} onClick={onSend}>{busy ? S.learnerSending : `${S.passRequestSend} (${count})`}</Btn>
      </div>
    </>
  );
}

export function QrReprintHistory({ requests, busy, onWithdraw }) {
  if (requests.length === 0) return <p className="class-note">{S.qrRequestEmpty}</p>;
  return (
    <ul className="request-list" aria-label={S.passRequestHistory}>
      {requests.map((request) => (
        <li key={request.id} className="request-row">
          <div className="request-row-top">
            <span className="request-row-title">{request.displayName}</span>
            <span className={`class-chip class-chip--${request.status}`}>{QR_STATUS_LABEL[request.status]}</span>
          </div>
          <div className="request-row-detail">{[QR_REASON_LABEL[request.reason], request.note].filter(Boolean).join(' · ')}</div>
          {request.status === 'declined' && request.declineReason && <div className="request-row-reason">{S.requestReasonLabel}: {request.declineReason}</div>}
          {request.status === 'pending' && (
            <button type="button" className="class-link" disabled={busy} aria-label={`${S.passRequestWithdraw}: ${request.displayName}`}
              onClick={() => onWithdraw(request.id)}>{S.passRequestWithdraw}</button>
          )}
        </li>
      ))}
    </ul>
  );
}

// An adviser's QR reprint requests for one class (spec 2026-12-04 Part 1). Keyed by class by the caller.
export default function QrReprintSheet({ sectionId, classLabel, onClose }) {
  const { learners, requests, loading, error: loadError, refresh } = useQrReprints(sectionId);
  const [view, setView] = useState('choose');
  const [picks, setPicks] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState(null); // { message, skipped: [{ studentId, name, text }] }
  const lock = useRef(false);
  const choosing = view === 'choose';
  useEffect(() => { if (learners) setPicks((current) => pruneQrPicks(current, learners)); }, [learners]);

  const run = async (work) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setAnswer(null);
    try { setAnswer(await work()); }
    catch (e) { setError(schoolError(e)); }
    finally { lock.current = false; setBusy(false); refresh(); }
  };
  const send = () => run(async () => {
    const { data } = await callable('requestQrReprintsFn')({ sectionId, items: qrItems(learners, picks), note: note.trim() });
    setPicks({}); setNote('');
    const names = new Map(learners.map((l) => [l.studentId, l.displayName]));
    return { message: data.created.length ? S.passRequestSent : '',
      skipped: data.skipped.map(({ studentId, reason }) => ({ studentId, name: names.get(studentId) || studentId, text: qrBlockerText(reason) })) };
  });
  const withdraw = (requestId) => run(async () => {
    await callable('withdrawQrReprintFn')({ requestId });
    return { message: S.learnerRequestWithdrawn, skipped: [] };
  });
  const toggle = (studentId) => setPicks((current) => {
    const { [studentId]: choice, ...rest } = current;
    return choice === undefined ? { ...current, [studentId]: '' } : rest;
  });
  const choose = (studentId, reason) => setPicks((current) => ({ ...current, [studentId]: reason }));
  const show = (next) => { setView(next); setError(''); setAnswer(null); };

  return (
    <Sheet title={S.qrRequestTitle} hint={choosing ? `${classLabel} · ${S.qrRequestHint}` : classLabel} busy={busy} onClose={onClose}>
      <div className="class-session-switch pass-switch" role="group" aria-label={S.qrRequestTitle}>
        <button type="button" aria-pressed={choosing} disabled={busy} onClick={() => show('choose')}>{S.passRequestChoose}</button>
        <button type="button" aria-pressed={!choosing} disabled={busy} onClick={() => show('sent')}>{S.passRequestHistory}</button>
      </div>
      {answer?.message && <Banner>{answer.message}</Banner>}
      {answer?.skipped.length > 0 && (
        <div role="alert" className="p-banner p-banner--warn pass-skipped">
          <span>{S.passRequestSkipped}</span>
          <ul>{answer.skipped.map((s) => <li key={s.studentId}>{s.name}: {s.text}</li>)}</ul>
        </div>
      )}
      {!choosing && error && <Banner tone="danger">{error}</Banner>}
      {loadError && <Banner tone="danger" action={<Btn variant="ghost" onClick={refresh}>{S.passRequestRetry}</Btn>}>{loadError}</Banner>}
      {!learners && loading && <Spinner label={S.loading} />}
      {choosing && learners && (
        <QrReprintList learners={learners} picks={picks} note={note} busy={busy || loading} error={error}
          onToggle={toggle} onChoose={choose} onNote={setNote} onSend={send} onClose={onClose} />
      )}
      {!choosing && requests && <QrReprintHistory requests={requests} busy={busy} onWithdraw={withdraw} />}
      {!choosing && <Btn variant="ghost" disabled={busy} onClick={onClose} style={{ width: '100%', marginTop: 10 }}>{S.requestsClose}</Btn>}
    </Sheet>
  );
}
```

- [ ] **Step 9: Add the Class tab button** — in `parent/src/screens/school/ClassActions.jsx`:
  - add `onQrReprint` to the props after `onPassRequest`;
  - change the guard to `if (!onAddLearner && !onPhotos && !onPassRequest && !onQrReprint && !onSf2 && !requestTotal) return null;`;
  - after the pass request button add:

```jsx
      {onQrReprint && <Btn variant="ghost" onClick={onQrReprint}><Icon name="idCard" size={18} />{S.qrRequestButton}</Btn>}
```

  Add to `parent/src/screens/school/ClassActions.test.js`:

```js
  it('offers Request QR reprint only when its handler is given', () => {
    expect(render({ onQrReprint() {} })).toContain(S.qrRequestButton);
    expect(render({ onPassRequest() {} })).not.toContain(S.qrRequestButton);
  });
```

  (Import `S from '../../strings.js'` at the top of that test if it is not already imported.)

- [ ] **Step 10: Wire it into the Class tab** — in `parent/src/screens/school/ClassTab.jsx`:
  - next to the other lazy sheets: `const QrReprintSheet = lazy(() => import('./QrReprintSheet.jsx'));`
  - after `const passesOpen = …` (line 100):

```jsx
  const [qrFor, setQrFor] = useState('');
  const qrOpen = canPasses && qrFor === validSection;
```

  - change line 102 to `sheetOpen.current = Boolean(sheet) || sf2Open || photosOpen || passesOpen || qrOpen;`
  - next to the PassRequestSheet preload: `useEffect(() => { if (canPasses) import('./QrReprintSheet.jsx').catch(() => {}); }, [canPasses]);`
  - on `<ClassActions …>` after `onPassRequest=…`: `onQrReprint={canPasses ? () => setQrFor(validSection) : undefined}`
  - after the `{passesOpen && ( … )}` block:

```jsx
      {qrOpen && (
        <Suspense fallback={null}>
          <QrReprintSheet key={validSection} sectionId={validSection} classLabel={sectionLabel(section)} onClose={() => setQrFor('')} />
        </Suspense>
      )}
```

- [ ] **Step 11: Route the inbox notice** — in `parent/src/lib/school.js` line 35 change the condition to:

```js
  if (item.type === 'learner_request' || item.type === 'temp_pass_request' || item.type === 'qr_reprint_request') return '/school';
```

  and add to `parent/src/lib/school.test.js` (inside its `inboxDestination` describe block, or a new `it` if there is none):

```js
  it('opens the Class tab for a QR reprint notice', () => {
    expect(inboxDestination({ type: 'qr_reprint_request', requestId: 'r1' })).toBe('/school');
  });
```

- [ ] **Step 12: Run the Parent tests**

Run: `npm --prefix parent test`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add parent/src/lib/qrReprints.js parent/src/lib/qrReprints.test.js parent/src/hooks/useQrReprints.js parent/src/screens/school/QrReprintSheet.jsx parent/src/screens/school/QrReprintSheet.test.js parent/src/screens/school/ClassActions.jsx parent/src/screens/school/ClassActions.test.js parent/src/screens/school/ClassTab.jsx parent/src/lib/school.js parent/src/lib/school.test.js parent/src/strings.js
git commit -m "Add Request QR reprint to the Parent App Class tab"
```

---

### Task 6: SIMS — "QR requests" tab

**Files:**
- Create: `src/data/qrReprints.js`, `src/pages/idCards/QrRequestsTab.jsx`, `src/pages/idCards/QrRequestsTab.test.js`
- Modify: `src/pages/IDCardsPage.jsx`

**Interfaces:**
- Consumes: `listQrReprintRequestsFn`, `approveQrReprintFn`, `declineQrReprintFn` (Task 3); `QR_DECLINE_MAX`.
- Produces: `listQrReprintRequests(status)`, `approveQrReprint(requestId)`, `declineQrReprint(requestId, reason)`; default `QrRequestsTab()`; named `QrRequestTable({ rows, filter, busy, onApprove, onDecline })`.

- [ ] **Step 1: Write the data wrappers** — `src/data/qrReprints.js`

```js
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';

const call = async (name, data) => (await httpsCallable(functions, name)(data)).data;

// Adviser QR reprint requests (functions/src/handlers/qrReprints.js); administrators only.
// { requests, truncated }; 'pending' and 'approved' oldest first, 'printed' and 'declined' newest first; at most 200.
export const listQrReprintRequests = (status) => call('listQrReprintRequestsFn', { status });
// { ok: true }: approves into the Saved batch, or adds an approved request back when it left the batch.
export const approveQrReprint = (requestId) => call('approveQrReprintFn', { requestId });
// { ok: true }: closes the request, tells the adviser, and takes out the batch entry it added.
export const declineQrReprint = (requestId, reason) => call('declineQrReprintFn', { requestId, reason });
```

- [ ] **Step 2: Write the failing test** — `src/pages/idCards/QrRequestsTab.test.js`

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));

import { QrRequestTable } from './QrRequestsTab.jsx';

const row = (id, over = {}) => ({ id, studentId: `s${id}`, displayName: `Learner ${id}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: '', requestedByName: 'Ava Adviser', status: 'pending', declineReason: '', blocker: null, inBatch: false, ...over });
const table = (props) => renderToStaticMarkup(React.createElement(QrRequestTable, { rows: [], filter: 'pending', busy: false, onApprove() {}, onDecline() {}, ...props }));

describe('QrRequestTable', () => {
  it('offers Approve and Decline on a waiting request', () => {
    const html = table({ rows: [row('1', { note: 'Fell in the river' })] });
    expect(html).toContain('Learner 1');
    expect(html).toContain('Lost');
    expect(html).toContain('Fell in the river');
    expect(html).toContain('Approve');
    expect(html).toContain('Decline');
  });
  it('suggests declining a request that can no longer be met, without Approve', () => {
    const html = table({ rows: [row('2', { blocker: 'not-in-class' })] });
    expect(html).toContain('Decline suggested');
    expect(html).not.toContain('>Approve<');
  });
  it('shows approved requests in the batch, and offers Add to batch again when one left it', () => {
    expect(table({ filter: 'approved', rows: [row('3', { status: 'approved', inBatch: true })] })).toContain('In saved batch');
    const html = table({ filter: 'approved', rows: [row('4', { status: 'approved', inBatch: false })] });
    expect(html).toContain('Not in batch');
    expect(html).toContain('Add to batch again');
  });
  it('shows the decline reason in history and no actions', () => {
    const html = table({ filter: 'declined', rows: [row('5', { status: 'declined', declineReason: 'Card found' })] });
    expect(html).toContain('Card found');
    expect(html).not.toContain('Approve');
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npx vitest run src/pages/idCards/QrRequestsTab.test.js`
Expected: FAIL — cannot find `./QrRequestsTab.jsx`.

- [ ] **Step 4: Write the tab** — `src/pages/idCards/QrRequestsTab.jsx`

```jsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Btn, Card, EmptyState, Field, Modal } from '../../components/ui.jsx';
import { approveQrReprint, declineQrReprint, listQrReprintRequests } from '../../data/qrReprints.js';
import { QR_DECLINE_MAX } from '../../../shared/qrReprints.js';
import { S, T } from '../../styles.js';

// Adviser requests to reprint official QR cards (spec 2026-12-04 Part 1). Approving adds the learner to
// the Saved batch; printing the batch closes the request and tells the adviser.
const REASON = { lost: 'Lost', damaged: 'Damaged' };
const BLOCKER_TEXT = {
  'not-in-class': 'No longer enrolled in the requested class', inactive: 'Learner is not active', 'no-lrn': 'No LRN on record',
  'not-printed': 'Card not printed for the current LRN',
};
const FILTERS = [['pending', 'Waiting'], ['approved', 'Approved'], ['printed', 'Printed'], ['declined', 'Declined']];
const EMPTY = {
  pending: ['No requests waiting', 'QR reprint requests from class advisers appear here.'],
  approved: ['No approved requests', 'Approved requests wait here until their cards are printed.'],
  printed: ['No printed requests yet', 'Requests closed by printing this school year appear here.'],
  declined: ['No declined requests', 'Requests declined this school year appear here.'],
};
const message = (error, fallback) => (String(error?.code ?? '').startsWith('functions/') && error.code !== 'functions/internal' && error.message ? error.message : fallback);

export function QrRequestTable({ rows, filter, busy, onApprove, onDecline }) {
  const open = filter === 'pending' || filter === 'approved';
  return (
    <div className="sims-table-scroll" role="region" aria-label="QR requests" tabIndex={0}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={S.thead}>
          <th style={S.th}>Name</th><th style={S.th}>LRN</th><th style={S.th}>Section</th><th style={S.th}>Reason</th>
          <th style={S.th}>Requested by</th><th style={S.th}>{filter === 'declined' ? 'Decline reason' : 'Note'}</th>
          {open && <th style={S.th}><span className="sims-sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            <td style={S.tdStrong}>
              {r.displayName}
              {open && (r.blocker || filter === 'approved') && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontWeight: 400 }}>
                  {r.blocker && <Badge tone="warning">Decline suggested</Badge>}
                  {r.blocker && <span style={{ color: T.inkMuted }}>{BLOCKER_TEXT[r.blocker] ?? 'Can no longer be met'}</span>}
                  {!r.blocker && filter === 'approved' && (r.inBatch ? <Badge tone="info">In saved batch</Badge> : <Badge tone="warning">Not in batch</Badge>)}
                </div>
              )}
            </td>
            <td style={{ ...S.td, ...T.num }}>{r.lrn || '—'}</td>
            <td style={S.td}>{`Grade ${r.gradeLevel} - ${r.sectionName || '—'}`}</td>
            <td style={S.td}>{REASON[r.reason] ?? '—'}</td>
            <td style={S.td}>{r.requestedByName || '—'}</td>
            <td style={{ ...S.td, minWidth: 180, maxWidth: 320, overflowWrap: 'break-word' }}>{(filter === 'declined' ? r.declineReason : r.note) || '—'}</td>
            {open && <td style={S.tdActions}>
              {!r.blocker && filter === 'pending' && <Btn disabled={busy} onClick={() => onApprove(r)}>Approve</Btn>}
              {!r.blocker && filter === 'approved' && !r.inBatch && <Btn variant="ghost" disabled={busy} onClick={() => onApprove(r)}>Add to batch again</Btn>}
              <Btn variant="ghost-danger" aria-label={`Decline the request for ${r.displayName}`} disabled={busy} onClick={() => onDecline(r)}>Decline</Btn>
            </td>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function DeclineDialog({ request, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!reason.trim()) { setError('Tell the adviser why the request is declined.'); return; }
    setBusy(true); setError('');
    try { await declineQrReprint(request.id, reason.trim()); onDone('Request declined. The adviser was notified.'); }
    catch (failure) { setError(message(failure, 'The request could not be declined. Please try again.')); setBusy(false); }
  };
  return (
    <Modal title="Decline request?" onClose={onClose} dismissible={!busy}>
      <form onSubmit={submit} noValidate>
        <p className="sims-dialog-body">{`QR reprint for ${request.displayName}. The adviser sees this reason in the Parent App.`}</p>
        <Field label="Reason" error={error || undefined}>
          <textarea className="sims-input" rows={3} maxLength={QR_DECLINE_MAX} required value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <div className="sims-dialog-actions">
          <Btn type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant="danger" loading={busy}>Decline</Btn>
        </div>
      </form>
    </Modal>
  );
}

export default function QrRequestsTab() {
  const [filter, setFilter] = useState('pending');
  const [state, setState] = useState({ rows: [], truncated: false, loading: true, error: null });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [declining, setDeclining] = useState(null);
  const ticket = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++ticket.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const result = await listQrReprintRequests(filter);
      if (mine === ticket.current) setState({ rows: result?.requests ?? [], truncated: !!result?.truncated, loading: false, error: null });
    } catch (error) { if (mine === ticket.current) setState((s) => ({ ...s, loading: false, error })); }
  }, [filter]);
  useEffect(() => { setState({ rows: [], truncated: false, loading: true, error: null }); reload(); }, [reload]);

  const approve = async (r) => {
    setBusy(true); setNotice('');
    try { await approveQrReprint(r.id); setNotice(`${r.displayName} was added to the Saved batch.`); }
    catch (failure) { setNotice(message(failure, 'The request could not be approved. Please try again.')); }
    finally { setBusy(false); reload(); }
  };

  return (
    <div style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>
          Approved requests go to the Saved batch. Printing the batch closes them and tells the adviser the card is ready.
        </p>
        {notice && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{notice}</p>}
        <div role="group" aria-label="Show requests" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FILTERS.map(([key, label]) => (
            <Btn key={key} variant={filter === key ? 'solid' : 'ghost'} aria-pressed={filter === key} disabled={busy}
              onClick={() => { setFilter(key); setNotice(''); }}>{label}</Btn>
          ))}
        </div>
        {state.truncated && <p style={{ margin: '10px 0 0', fontSize: 13, color: T.inkMuted }}>Only the first 200 requests are shown.</p>}
      </Card>
      {state.error ? (
        <Card style={{ padding: 20 }}>
          <p role="alert" className="sims-feedback">Could not load the requests. Please try again.</p>
          <Btn onClick={reload}>Try again</Btn>
        </Card>
      ) : state.loading && state.rows.length === 0 ? (
        <div className="sims-loading" role="status"><span className="sims-sr-only">Loading requests…</span>
          <div className="sims-skeleton" aria-hidden="true"><span /><span /><span /></div></div>
      ) : state.rows.length === 0 ? (
        <Card style={{ padding: 20 }}><EmptyState title={EMPTY[filter][0]} hint={EMPTY[filter][1]} /></Card>
      ) : (
        <Card><QrRequestTable rows={state.rows} filter={filter} busy={busy} onApprove={approve} onDecline={(r) => { setNotice(''); setDeclining(r); }} /></Card>
      )}
      {declining && (
        <DeclineDialog request={declining} onClose={() => setDeclining(null)}
          onDone={(text) => { setDeclining(null); setNotice(text); reload(); }} />
      )}
    </div>
  );
}
```

- [ ] **Step 5: Add the tab for administrators** — in `src/pages/IDCardsPage.jsx`:
  - import: `import QrRequestsTab from './idCards/QrRequestsTab.jsx';`
  - change `ADMIN_TABS` to `[['section', 'By section'], ['queue', 'Saved batch'], ['qr', 'QR requests'], ['requests', 'Requests'], ['temp', 'Temporary passes']]`
  - in the tab panel, replace the ternary with:

```jsx
        {tab === 'qr'
          ? <QrRequestsTab />
          : PASS_TAB_KEYS.includes(tab)
            ? <PassesPanel tab={tab} me={me} schoolYear={schoolYear} pending={pending} />
            : <OfficialCardsPanel tab={tab} me={me} schoolYear={schoolYear} />}
```

- [ ] **Step 6: Run the SIMS tests**

Run: `npm test`
Expected: PASS (including the new tab test and the existing `PassRequestsTab`/ID card tests).

- [ ] **Step 7: Commit**

```bash
git add src/data/qrReprints.js src/pages/idCards/QrRequestsTab.jsx src/pages/idCards/QrRequestsTab.test.js src/pages/IDCardsPage.jsx
git commit -m "Add the QR requests tab to SIMS ID Cards"
```

---

### Task 7: Whole-change verification

**Files:** none changed unless a check fails.

- [ ] **Step 1: SIMS unit tests** — `npm test` — Expected: PASS.
- [ ] **Step 2: Functions unit tests** — `node scripts/syncShared.mjs; npm --prefix functions test` — Expected: PASS.
- [ ] **Step 3: Parent tests** — `npm --prefix parent test` — Expected: PASS.
- [ ] **Step 4: Rules tests** — `npm run test:rules` — Expected: PASS.
- [ ] **Step 5: Functions emulator suite (about 15 minutes, background)** — `npm run test:functions` — Expected: PASS.
- [ ] **Step 6: Builds** — load `VITE_*` from the main checkout's `.env` and `parent/.env` into the process only (never copy or print them); `npm run build; npm --prefix parent run build; npm --prefix parent run size` — Expected: both build; parent size under 260 KB.
- [ ] **Step 7: Browser check on the emulator** (memory `emulator-browser-check`): as an adviser, request a reprint for a printed learner (Lost); as an administrator in SIMS ID Cards › QR requests, approve it; confirm the learner is in Saved batch; print and mark printed; confirm the request shows Printed in SIMS and the adviser's inbox has "QR card … is ready for pick-up". Then file another, decline it, and confirm the adviser sees the reason.
- [ ] **Step 8: Commit any fixes.**

Release (after merge, not part of this plan): rules + indexes (wait for the two `qr_reprint_requests` indexes to build), functions (six callables + `onStudentWritten`), SIMS from the documented release tree (port `QrRequestsTab.jsx`, `qrReprints.js` data, `IDCardsPage.jsx`, `shared/qrReprints.js`; grep the bundle for the reCAPTCHA key), then `npm run deploy:parent`, byte-checked and recorded under `docs/audits/deployments/`.
