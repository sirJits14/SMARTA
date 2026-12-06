# Saved batch history Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show who added each Saved batch learner (and who approved and asked for it), and keep an append-only history of every add, removal, clear, print and decline, with a History view in the Saved batch tab.

**Architecture:** A new append-only Firestore collection `id_card_batch_log`. SIMS writes one log entry in the same `writeBatch` as each add, remove, clear and print; the QR approve/decline callables write theirs in the same transaction. A shared builder (`shared/idCardBatchLog.js`) shapes every entry so the client, the server and the seed script agree. Rules allow admins to *create* only well-formed entries under their own email at server time; nobody can update or delete from a client.

**Tech Stack:** React 19 + Vite (SIMS), Firebase JS SDK v12 (client), firebase-admin 13 / firebase-functions 6 (Cloud Functions, Node 22), Firestore rules v2, Vitest 4, `@firebase/rules-unit-testing`.

**Spec:** [docs/superpowers/specs/2026-12-06-saved-batch-history-design.md](../specs/2026-12-06-saved-batch-history-design.md)

## Global Constraints

- Collection name: `id_card_batch_log`. Entry fields, exactly: `studentId, lrn, name, sectionId, sectionLabel, schoolYear, event, actor, actorName, at, source, approvedBy, requestedBy, reprint, seeded`.
- `event` ∈ `added | removed | cleared | printed | declined`. Clients may write only `added | removed | cleared | printed`; `added` from a client only with `source` `search | approved`.
- `source` ∈ `search | approved | qr | before`. `before` is only for entries made before history began (seed script, or a batch entry with no `source` and no `requestId`).
- Batch entries (`id_card_batch/{studentId}`) gain `addedByName, source, approvedBy, requestedBy`. Existing `addedAt, addedBy, requestId` keep their meaning.
- UI words, verbatim: `Waiting to print`, `Reprint`, `Batch`, `History`, `Added by`, `via search`, `via Recently approved`, `via QR request`, `approved by`, `asked by`, `Recorded before history started`, `Printed by {name} on {date}`, `In the batch — waiting to print`, `Not printed from the batch`, `No batch history for these filters.`, `Load more`.
- The `Printed` badge becomes `Reprint` only in the Saved batch tab (batch rows and Add a learner results). Recently approved keeps `Printed`.
- Retention: 730 days (`cut.auditBeforeMs`), same as `audit_log`.
- Scope: Saved batch only. Do not log By section or Recently approved direct prints.
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never deploy from this plan. Release follows the documented SIMS release-tree flow after merge.

## Before you start

This is a git worktree. If `node_modules` is missing in the worktree root, `functions/` or `parent/`, junction them from the main checkout (see the project memory note "Worktree node_modules junctions"). `npm --prefix functions test` runs `scripts/syncShared.mjs` first, which copies `shared/` into `functions/shared/`; run it before functions tests so the new shared module is there.

Test commands used below:
- SIMS unit tests: `npx vitest run <path>` (whole suite: `npm test`)
- Functions unit tests: `npm --prefix functions test`
- Rules tests: `npm run test:rules` (starts the Firestore emulator)
- Functions emulator tests: `npm run test:functions` (single file: `firebase emulators:exec --only firestore,auth "npm --prefix functions run test:emulator -- test/emulator/<file>"`)

## File map

| File | Responsibility |
|---|---|
| `shared/idCardBatchLog.js` (new) | Collection name, entry builder, name/section words, origin of a batch entry. Shared by SIMS, functions, seed. |
| `shared/idCardBatchLog.test.js` (new) | Tests for the builder. |
| `src/data/idCards.js` | Batch writes; now also write log entries in the same batch. |
| `src/data/idCards.test.js` | Rewritten expectations. |
| `src/data/idCardBatchLog.js` (new) | History queries (one page at a time). |
| `src/data/idCardBatchLog.test.js` (new) | Query-shape tests. |
| `src/lib/idCardBatchLog.js` (new) | Words: row line, details, event labels/tones, learner summary, time-range start. |
| `src/lib/idCardBatchLog.test.js` (new) | Tests for the words + index presence. |
| `src/pages/idCards/SavedBatchTab.jsx` | New call signatures, row line, `Reprint` badge, Batch/History switch. |
| `src/pages/idCards/BatchHistoryView.jsx` (new) | History view. |
| `src/pages/idCards/RecentlyApprovedTab.jsx` | New `addApprovedToBatch` call. |
| `firestore.rules`, `firestore.indexes.json` | Log rules; four indexes. |
| `tests/rules/idCardBatchLog.test.js` (new) | Rules tests. |
| `functions/src/lib/approvedCards.js`, `functions/src/handlers/learnerRequests.js`, `functions/src/lib/approvedCardBackfill.js` | Carry `requestedByName` into Recently approved. |
| `functions/src/handlers/qrReprints.js` | Log QR approvals and declines; richer batch entry. |
| `functions/src/handlers/scheduled.js` | Delete log entries older than 730 days. |
| `functions/src/lib/batchLogSeed.js` (new), `functions/scripts/seedBatchLog.mjs` (new) | One-time seed of past data. |
| `functions/test/emulator/*.test.js` | QR, learner request, backfill, retention, seed tests. |

---

### Task 1: Shared log entry builder

**Files:**
- Create: `shared/idCardBatchLog.js`
- Test: `shared/idCardBatchLog.test.js`

**Interfaces:**
- Produces:
  - `BATCH_LOG: 'id_card_batch_log'`
  - `batchSectionLabel(section | null) → string` (`'Grade 7 - Rizal'`, `'Grade 11 - Acacia · STEM'`, `''`)
  - `batchLogName(student | null) → string` (`'DELA CRUZ, JUAN S. JR.'`, `''`)
  - `batchOrigin(entry | null) → { source, approvedBy, requestedBy }`
  - `batchLogEntry({ event, actor, actorName, at, schoolYear, studentId, student, section, origin, reprint, seeded, lrn }) → object` with exactly the 15 Global-Constraints fields.

- [ ] **Step 1: Write the failing test**

Create `shared/idCardBatchLog.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { BATCH_LOG, batchLogEntry, batchLogName, batchOrigin, batchSectionLabel } from './idCardBatchLog.js';

describe('Saved batch history entries', () => {
  it('names the collection', () => {
    expect(BATCH_LOG).toBe('id_card_batch_log');
  });

  it('writes the learner name the way SIMS rosters do', () => {
    expect(batchLogName({ lastName: 'Dela Cruz', firstName: 'Juan', middleName: ' Santos ', extName: 'Jr.' })).toBe('DELA CRUZ, JUAN S. JR.');
    expect(batchLogName({ lastName: 'Cruz', firstName: 'Ana' })).toBe('CRUZ, ANA');
    expect(batchLogName(null)).toBe('');
  });

  it('labels a section like the Saved batch headings', () => {
    expect(batchSectionLabel({ id: 'a', gradeLevel: 7, name: 'Rizal' })).toBe('Grade 7 - Rizal');
    expect(batchSectionLabel({ id: 'b', gradeLevel: '11', name: 'Acacia', strand: 'STEM' })).toBe('Grade 11 - Acacia · STEM');
    expect(batchSectionLabel(null)).toBe('');
  });

  it('works out how a batch entry got there, including entries from before history', () => {
    expect(batchOrigin({ source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava' })).toEqual({ source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava' });
    expect(batchOrigin({ addedBy: 'a@b', requestId: 'Q1' })).toEqual({ source: 'qr', approvedBy: '', requestedBy: '' });
    expect(batchOrigin({ addedBy: 'a@b' })).toEqual({ source: 'before', approvedBy: '', requestedBy: '' });
    expect(batchOrigin(null)).toEqual({ source: 'before', approvedBy: '', requestedBy: '' });
  });

  it('builds an entry with exactly the logged fields', () => {
    const entry = batchLogEntry({
      event: 'added', actor: 'admin@bnhs.edu.ph', actorName: 'Sir Geths', at: 'NOW', schoolYear: '2026-2027', studentId: 's1',
      student: { id: 's1', lrn: 111, lastName: 'Cruz', firstName: 'Ana' }, section: { id: 'sec1', gradeLevel: 7, name: 'Rizal' },
      origin: { source: 'search', approvedBy: '', requestedBy: '' }, reprint: 1,
    });
    expect(entry).toEqual({
      studentId: 's1', lrn: '111', name: 'CRUZ, ANA', sectionId: 'sec1', sectionLabel: 'Grade 7 - Rizal', schoolYear: '2026-2027',
      event: 'added', actor: 'admin@bnhs.edu.ph', actorName: 'Sir Geths', at: 'NOW', source: 'search', approvedBy: '', requestedBy: '',
      reprint: true, seeded: false,
    });
  });

  it('keeps a missing learner or section as empty words, and lets the seed give the printed LRN', () => {
    const entry = batchLogEntry({ event: 'printed', actor: 'a@b', at: 'T', schoolYear: 'SY', studentId: 'gone', student: null, section: null,
      origin: { source: 'before', approvedBy: '', requestedBy: '' }, seeded: true, lrn: 'OLD' });
    expect(entry).toMatchObject({ lrn: 'OLD', name: '', sectionId: '', sectionLabel: '', actorName: '', reprint: false, seeded: true });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run shared/idCardBatchLog.test.js`
Expected: FAIL, `Failed to resolve import "./idCardBatchLog.js"`.

- [ ] **Step 3: Write the implementation**

Create `shared/idCardBatchLog.js`:

```js
// Saved batch history (spec 2026-12-06). One append-only entry per add, removal, clear, print or decline,
// written in the same write as the change it records. SIMS writes added/removed/cleared/printed; the
// server writes QR approvals (added, source 'qr') and declines. Shared so SIMS, functions and the seed
// script build identical entries. firestore.rules checks the same field list.
export const BATCH_LOG = 'id_card_batch_log';

export const batchSectionLabel = (section) =>
  (section ? `Grade ${section.gradeLevel} - ${section.name}${section.strand ? ` · ${section.strand}` : ''}` : '');

// The same words as SIMS's roster fullName (src/lib/roster.js): "DELA CRUZ, JUAN S. JR."
export function batchLogName(student) {
  if (!student) return '';
  const mi = student.middleName?.trim() ? ` ${student.middleName.trim()[0]}.` : '';
  const ext = student.extName?.trim() ? ` ${student.extName.trim()}` : '';
  return `${student.lastName ?? ''}, ${student.firstName ?? ''}${mi}${ext}`.toUpperCase();
}

// How a batch entry got there. Entries written before history began carry no source: a requestId means
// an approved QR request put them there; anything else is 'before'.
export const batchOrigin = (entry) => ({
  source: entry?.source || (entry?.requestId ? 'qr' : 'before'),
  approvedBy: entry?.approvedBy || '',
  requestedBy: entry?.requestedBy || '',
});

// `lrn` overrides the learner's current LRN (the seed logs the LRN a past card was printed for).
export const batchLogEntry = ({
  event, actor, actorName = '', at, schoolYear, studentId, student = null, section = null, origin, reprint = false, seeded = false, lrn,
}) => ({
  studentId,
  lrn: String(lrn ?? student?.lrn ?? ''),
  name: batchLogName(student),
  sectionId: section?.id || '',
  sectionLabel: batchSectionLabel(section),
  schoolYear,
  event,
  actor,
  actorName: actorName || '',
  at,
  source: origin.source,
  approvedBy: origin.approvedBy,
  requestedBy: origin.requestedBy,
  reprint: Boolean(reprint),
  seeded: Boolean(seeded),
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run shared/idCardBatchLog.test.js`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add shared/idCardBatchLog.js shared/idCardBatchLog.test.js
git commit -m "feat: shared Saved batch history entry builder

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: SIMS writes log entries with every batch change

**Files:**
- Modify: `src/data/idCards.js` (whole file below)
- Modify: `src/pages/idCards/SavedBatchTab.jsx` (call sites only)
- Modify: `src/pages/idCards/RecentlyApprovedTab.jsx:45`
- Test: `src/data/idCards.test.js` (whole file below)

**Interfaces:**
- Consumes: `BATCH_LOG`, `batchLogEntry`, `batchOrigin` (Task 1); `isOfficialCardPrinted(student)` from `shared/tempPass.js`.
- Produces (new signatures; `BatchItem = { studentId, student|null, section|null, entry|null }`, `entry` = the `id_card_batch` document):
  - `addToIdCardBatch({ student, section }, me, schoolYear)`: 3 ops
  - `addApprovedToBatch(entries: { student, section, approval }[], me, schoolYear)`: 3 ops each
  - `removeFromIdCardBatch(item: BatchItem, me, schoolYear)`: 2 ops
  - `clearIdCardBatch(items: BatchItem[], me, schoolYear)`: 2 ops each
  - `markBatchPrinted(items: BatchItem[], me, schoolYear)`: 4 ops each
  - Unchanged: `markIdCardsPrinted(students, me)`, `dismissApproved(ids)`.
  - Batch entry written on add: `{ addedAt, addedBy, addedByName, source, approvedBy, requestedBy }`.

- [ ] **Step 1: Write the failing test**

Replace `src/data/idCards.test.js` with:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/data/idCards.test.js`
Expected: FAIL. The add/remove/clear/print expectations differ (no log op, old signatures).

- [ ] **Step 3: Write the implementation**

Replace `src/data/idCards.js` with:

```js
import { collection, doc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase.js';
import { BATCH_LOG, batchLogEntry, batchOrigin } from '../../shared/idCardBatchLog.js';
import { isOfficialCardPrinted } from '../../shared/tempPass.js';

const OPS_PER_BATCH = 500; // Firestore's hard limit per writeBatch
const BATCH = 'id_card_batch';
const APPROVED = 'id_card_approved';

const printedMark = (student, me) =>
  ({ idCard: { printedAt: serverTimestamp(), printedBy: me.email, lrn: student.lrn } });

// Runs `write(batch, item)` for every item, committing before a batch would
// pass Firestore's operation limit. `opsPerItem` is how many writes each
// item adds.
async function writeInChunks(items, opsPerItem, write) {
  const size = Math.floor(OPS_PER_BATCH / opsPerItem);
  for (let i = 0; i < items.length; i += size) {
    const batch = writeBatch(db);
    items.slice(i, i + size).forEach((item) => write(batch, item));
    await batch.commit();
  }
}

// Saved batch history (spec 2026-12-06): every batch change below adds its log entry to the same
// write, so the change and its record are saved together or not at all. A BatchItem is
// { studentId, student, section, entry }: student and section are null when the learner record or
// their enrollment is missing; entry is the id_card_batch document (null for a new add).
const logTo = (batch, event, item, me, schoolYear, origin = batchOrigin(item.entry)) =>
  batch.set(doc(collection(db, BATCH_LOG)), batchLogEntry({
    event, actor: me.email, actorName: me.name, at: serverTimestamp(), schoolYear,
    studentId: item.studentId, student: item.student, section: item.section, origin, reprint: isOfficialCardPrinted(item.student),
  }));

const addTo = (batch, { student, section }, me, schoolYear, origin) => {
  batch.set(doc(db, BATCH, student.id), { addedAt: serverTimestamp(), addedBy: me.email, addedByName: me.name || '', ...origin });
  batch.delete(doc(db, APPROVED, student.id));
  logTo(batch, 'added', { studentId: student.id, student, section }, me, schoolYear, origin);
};

// Records that each learner's card was printed for their current LRN;
// isIdCardPrinted in src/lib/idCardQueue.js reads it back. A printed learner
// also leaves Recently approved; deleting a document that isn't there does nothing.
// Prints from By section and Recently approved are not part of the Saved batch history.
export const markIdCardsPrinted = (students, me) =>
  writeInChunks(students, 2, (batch, student) => {
    batch.set(doc(db, 'students', student.id), printedMark(student, me), { merge: true });
    batch.delete(doc(db, APPROVED, student.id));
  });

export const removeFromIdCardBatch = (item, me, schoolYear) =>
  writeInChunks([item], 2, (batch) => {
    batch.delete(doc(db, BATCH, item.studentId));
    logTo(batch, 'removed', item, me, schoolYear);
  });

export const clearIdCardBatch = (items, me, schoolYear) =>
  writeInChunks(items, 2, (batch, item) => {
    batch.delete(doc(db, BATCH, item.studentId));
    logTo(batch, 'cleared', item, me, schoolYear);
  });

// Marking and leaving the batch share one write, so a learner is never
// marked printed while still waiting in the batch, or the other way round.
// `reprint` is read before the mark, so it says whether a card existed before this print.
export const markBatchPrinted = (items, me, schoolYear) =>
  writeInChunks(items, 4, (batch, item) => {
    batch.set(doc(db, 'students', item.studentId), printedMark(item.student, me), { merge: true });
    batch.delete(doc(db, BATCH, item.studentId));
    batch.delete(doc(db, APPROVED, item.studentId));
    logTo(batch, 'printed', item, me, schoolYear);
  });

// Recently approved holds new learners whose add request was approved. Moving
// them to the saved batch and leaving Recently approved share one write.
// `entries` are Recently approved rows: { student, section, approval }.
export const addApprovedToBatch = (entries, me, schoolYear) =>
  writeInChunks(entries, 3, (batch, entry) => addTo(batch, entry, me, schoolYear, {
    source: 'approved', approvedBy: entry.approval?.approvedByName || '', requestedBy: entry.approval?.requestedByName || '',
  }));

export const dismissApproved = (studentIds) =>
  writeInChunks(studentIds, 1, (batch, id) => batch.delete(doc(db, APPROVED, id)));

// The saved batch stores only who was added; the card's details are read
// live from the learner's records when it prints. Adding also takes the
// learner off Recently approved, so they cannot be printed from both lists.
export const addToIdCardBatch = (entry, me, schoolYear) =>
  writeInChunks([entry], 3, (batch) => addTo(batch, entry, me, schoolYear, { source: 'search', approvedBy: '', requestedBy: '' }));
```

- [ ] **Step 4: Update the call sites**

In `src/pages/idCards/RecentlyApprovedTab.jsx` replace line 45:

```jsx
  const toBatch = () => action.run('batch', async () => { await addApprovedToBatch(chosen, me, schoolYear); clearSelection(); });
```

In `src/pages/idCards/SavedBatchTab.jsx`:

a) After the `printableStudents` line (line 26) add:

```jsx
  // Each batch learner as the history needs them: who they are, their section, and their batch entry.
  const docById = useMemo(() => new Map(batchDocs.map((d) => [d.id, d])), [batchDocs]);
  const items = useMemo(() => new Map([
    ...printable.map(({ student, section }) => [student.id, { studentId: student.id, student, section, entry: docById.get(student.id) || null }]),
    ...notPrintable.map(({ id, student }) => [id, { studentId: id, student, section: null, entry: docById.get(id) || null }]),
  ]), [printable, notPrintable, docById]);
  const itemOf = (student) => items.get(student.id) || { studentId: student.id, student, section: null, entry: null };
```

b) Replace line 37 (`useIdCardPrintConfirm` call) with:

```jsx
  const markPrinted = (students, who) => markBatchPrinted(students.map(itemOf), who, schoolYear);
  const { printAndConfirm, confirmDialog, notice } = useIdCardPrintConfirm(me, { mark: markPrinted, adviserNotice: { sections, enrollments, schoolYear } });
```

c) Replace lines 43–44 (`add`, `remove`) with:

```jsx
  const add = (entry) => { setQuery(''); action.run('add', () => addToIdCardBatch(entry, me, schoolYear)); };
  const remove = (id) => action.run('remove', () => removeFromIdCardBatch(items.get(id), me, schoolYear));
```

d) In the search results map (line 57) change `{results.map(({ student, section }) => (` to `{results.map((entry) => { const { student, section } = entry; return (` and close it with `); })}` instead of `))}`. Change the Add button's handler to `onClick={() => add(entry)}`.

e) Replace the Clear batch `onYes` (line 138) with:

```jsx
          onYes={async () => { await clearIdCardBatch([...items.values()], me, schoolYear); setConfirmClear(false); }}
```

- [ ] **Step 5: Run tests and build**

Run: `npx vitest run src/data/idCards.test.js && npx vitest run src/lib src/pages/idCards && npm run build`
Expected: all PASS. Build succeeds with no import errors.

- [ ] **Step 6: Commit**

```bash
git add src/data/idCards.js src/data/idCards.test.js src/pages/idCards/SavedBatchTab.jsx src/pages/idCards/RecentlyApprovedTab.jsx
git commit -m "feat: log Saved batch adds, removals, clears and prints in the same write

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Firestore rules and indexes for the log

**Files:**
- Modify: `firestore.rules` (next to `match /id_card_batch/{studentId}`, line 173)
- Modify: `firestore.indexes.json`
- Create: `tests/rules/idCardBatchLog.test.js`

**Interfaces:**
- Consumes: entry shape from Task 1.
- Produces: rules that allow admin `create` of client events; four composite indexes used by Task 7.

- [ ] **Step 1: Write the failing rules test**

Create `tests/rules/idCardBatchLog.test.js`:

```js
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, seed, seedBaseline, as, anon, ok, denied, STAFF, JHS, KIOSK, GUARDIAN_A, ANON } from './helpers.js';

const now = () => firebase.firestore.FieldValue.serverTimestamp();
const entry = (over = {}) => ({
  studentId: 'S1', lrn: '100000000001', name: 'CRUZ, ANA', sectionId: 'SEC1', sectionLabel: 'Grade 7 - Rizal', schoolYear: '2026-2027',
  event: 'removed', actor: 'registrar@bnhs.edu', actorName: 'Registrar', at: now(), source: 'search', approvedBy: '', requestedBy: '',
  reprint: false, seeded: false, ...over,
});
const log = (db) => db.collection('id_card_batch_log');

let env;
beforeAll(async () => { env = await setup(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore(); await seedBaseline(env);
  await seed(env, async (db) => {
    await db.doc('users/jhs@bnhs.edu').set({ name: 'JHS', role: 'jhs_coord', gradeLevel: null, disabled: false });
    await db.doc('id_card_batch_log/L1').set({ ...entry(), at: new Date() });
  });
});

describe('id_card_batch_log', () => {
  it('admins read the history and log each client event under their own email at server time', async () => {
    const db = as(env, STAFF);
    await ok(log(db).get());
    for (const event of ['removed', 'cleared', 'printed']) await ok(log(db).add(entry({ event, source: 'qr' })));
    await ok(log(db).add(entry({ event: 'added', source: 'search' })));
    await ok(log(db).add(entry({ event: 'added', source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava' })));
  });

  it('refuses an entry that claims another actor, a client time, a server-only event or a seed', async () => {
    const db = as(env, STAFF);
    await denied(log(db).add(entry({ actor: 'someone@bnhs.edu' })));
    await denied(log(db).add(entry({ at: new Date() })));
    await denied(log(db).add(entry({ event: 'declined' })));
    await denied(log(db).add(entry({ event: 'added', source: 'qr' })));
    await denied(log(db).add(entry({ event: 'added', source: 'before' })));
    await denied(log(db).add(entry({ seeded: true })));
    await denied(log(db).add(entry({ event: 'edited' })));
    await denied(log(db).add(entry({ source: 'parent' })));
  });

  it('refuses extra, missing or mistyped fields', async () => {
    const db = as(env, STAFF);
    await denied(log(db).add(entry({ note: 'x' })));
    const { requestedBy, ...missing } = entry();
    await denied(log(db).add(missing));
    await denied(log(db).add(entry({ reprint: 'no' })));
    await denied(log(db).add(entry({ studentId: '' })));
    await denied(log(db).add(entry({ actorName: 7 })));
  });

  it('nobody can change or delete an entry from the app', async () => {
    const db = as(env, STAFF);
    await denied(db.doc('id_card_batch_log/L1').update({ event: 'printed' }));
    await denied(db.doc('id_card_batch_log/L1').set(entry()));
    await denied(db.doc('id_card_batch_log/L1').delete());
  });

  for (const [label, who] of [['coordinator', JHS], ['kiosk', KIOSK], ['guardian', GUARDIAN_A], ['anonymous sign-in', ANON]]) {
    it(`${label} can neither read nor write`, async () => {
      const db = as(env, who);
      await denied(db.doc('id_card_batch_log/L1').get());
      await denied(log(db).get());
      await denied(log(db).add(entry({ actor: who.token.email ?? '' })));
    });
  }

  it('signed-out users can neither read nor write', async () => {
    await denied(anon(env).doc('id_card_batch_log/L1').get());
    await denied(log(anon(env)).add(entry()));
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:rules`
Expected: FAIL in `tests/rules/idCardBatchLog.test.js`. Admin reads and creates are denied, because no rule matches the collection yet. All other rules test files still pass.

- [ ] **Step 3: Add the rules**

In `firestore.rules`, directly after line 173 (`match /id_card_batch/{studentId} { allow read, write: if isAdmin(); }`) insert:

```
    // Saved batch history (spec 2026-12-06): append-only. SIMS logs its own adds, removals, clears and
    // prints in the same write as the change, under the signed-in admin's email at server time. QR
    // approvals (added, source 'qr'), declines and the one-time seed come from the server only.
    function validBatchLog(d) {
      let fields = ['studentId', 'lrn', 'name', 'sectionId', 'sectionLabel', 'schoolYear', 'event', 'actor', 'actorName',
        'at', 'source', 'approvedBy', 'requestedBy', 'reprint', 'seeded'];
      return d.keys().hasAll(fields) && d.keys().hasOnly(fields)
        && d.studentId is string && d.studentId.size() > 0 && d.schoolYear is string
        && d.lrn is string && d.name is string && d.sectionId is string && d.sectionLabel is string
        && d.actorName is string && d.approvedBy is string && d.requestedBy is string
        && d.actor == request.auth.token.email.lower() && d.at == request.time
        && d.event in ['added', 'removed', 'cleared', 'printed']
        && d.source in ['search', 'approved', 'qr', 'before']
        && (d.event != 'added' || d.source in ['search', 'approved'])
        && d.reprint is bool && d.seeded == false;
    }
    match /id_card_batch_log/{id} {
      allow read: if isAdmin();
      allow create: if isAdmin() && validBatchLog(request.resource.data);
      allow update, delete: if false;
    }
```

- [ ] **Step 4: Add the indexes**

In `firestore.indexes.json`, add these four entries to the `"indexes"` array (after the existing `audit_log` entry):

```json
    { "collectionGroup": "id_card_batch_log", "queryScope": "COLLECTION", "fields": [
      { "fieldPath": "schoolYear", "order": "ASCENDING" }, { "fieldPath": "at", "order": "DESCENDING" } ] },
    { "collectionGroup": "id_card_batch_log", "queryScope": "COLLECTION", "fields": [
      { "fieldPath": "schoolYear", "order": "ASCENDING" }, { "fieldPath": "event", "order": "ASCENDING" }, { "fieldPath": "at", "order": "DESCENDING" } ] },
    { "collectionGroup": "id_card_batch_log", "queryScope": "COLLECTION", "fields": [
      { "fieldPath": "studentId", "order": "ASCENDING" }, { "fieldPath": "at", "order": "DESCENDING" } ] },
    { "collectionGroup": "id_card_batch_log", "queryScope": "COLLECTION", "fields": [
      { "fieldPath": "studentId", "order": "ASCENDING" }, { "fieldPath": "event", "order": "ASCENDING" }, { "fieldPath": "at", "order": "DESCENDING" } ] },
```

Mind the commas so the JSON still parses. Check with `node -e "JSON.parse(require('fs').readFileSync('firestore.indexes.json','utf8'))"`.

- [ ] **Step 5: Run rules tests to verify they pass**

Run: `npm run test:rules`
Expected: PASS for every file, including `idCardBatch.test.js` and `idCardBatchLog.test.js`.

- [ ] **Step 6: Commit**

```bash
git add firestore.rules firestore.indexes.json tests/rules/idCardBatchLog.test.js
git commit -m "feat: append-only rules and indexes for Saved batch history

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Server: who asked, QR approvals and declines in the history

**Files:**
- Modify: `functions/src/lib/approvedCards.js`
- Modify: `functions/src/handlers/learnerRequests.js:379-380`
- Modify: `functions/src/lib/approvedCardBackfill.js:34-36`
- Modify: `functions/src/handlers/qrReprints.js` (imports, helpers, `approveQrReprint`, `declineQrReprint`)
- Test: `functions/test/emulator/learnerRequests.test.js:764-770`, `functions/test/emulator/approvedCardBackfill.test.js:31-35`, `functions/test/emulator/qrReprints.test.js`

**Interfaces:**
- Consumes: `BATCH_LOG`, `batchLogEntry`, `batchOrigin` (Task 1, via `functions/shared/` after `syncShared`); `isOfficialCardPrinted` from `functions/shared/tempPass.js`.
- Produces: `id_card_approved` entries gain `requestedByName` (Task 2 reads it as `approval.requestedByName`). QR-approved batch entries gain `addedByName, source: 'qr', approvedBy, requestedBy`. Log entries with event `added` (source `qr`) and `declined`.

- [ ] **Step 1: Write the failing tests**

a) In `functions/test/emulator/learnerRequests.test.js`, replace the test `logs a new learner for ID card printing, with who approved it` (lines 764–770) with:

```js
  it('logs a new learner for ID card printing, with who approved it and who asked', async () => {
    const { id } = await file();
    const { requestedByName } = await get(`learner_change_requests/${id}`);
    expect(requestedByName).toBeTruthy();
    await resolveLearnerRequest(deps('ca7'), { requestId: id, approve: true });
    const [created] = (await db().collection('students').where('lrn', '==', '200000000001').get()).docs;
    expect(await get(`id_card_approved/${created.id}`)).toEqual({
      approvedAt: expect.any(Timestamp), approvedByName: 'Cleo Curriculum', requestedByName, requestId: id, schoolYear: year,
    });
  });
```

b) In `functions/test/emulator/approvedCardBackfill.test.js`, in the test `logs an unprinted, still-enrolled new learner with the approver and time`, change the expectation to:

```js
    expect(await get('id_card_approved/S1')).toEqual({ approvedAt: decidedAt, approvedByName: 'Ada Admin', requestedByName: '', requestId: 'R-S1', schoolYear: year });
```

c) In `functions/test/emulator/qrReprints.test.js`:

- Replace line 118 with a profile name:

```js
const admin = () => ({ db: db(), now: () => NOW, uid: 'admin', email: 'admin@x.test', profile: { name: 'Ada Admin' } });
const batchLog = async (studentId) => (await db().collection('id_card_batch_log').where('studentId', '==', studentId).get()).docs.map((d) => d.data());
```

- In `approves into the Saved batch`, replace the `id_card_batch/S1` expectation with:

```js
    expect((await db().doc('id_card_batch/S1').get()).data()).toEqual({ addedAt: expect.any(Timestamp), addedBy: 'admin@x.test', addedByName: 'Ada Admin',
      requestId: id, source: 'qr', approvedBy: 'Ada Admin', requestedBy: 'Ava Adviser' });
    expect(await batchLog('S1')).toEqual([{
      studentId: 'S1', lrn: '100000000001', name: 'CRUZ, ANA B.', sectionId: 'SEC1', sectionLabel: 'Grade 7 - Rizal', schoolYear: year,
      event: 'added', actor: 'admin@x.test', actorName: 'Ada Admin', at: expect.any(Timestamp), source: 'qr', approvedBy: 'Ada Admin',
      requestedBy: 'Ava Adviser', reprint: true, seeded: false,
    }]);
```

- In `keeps a batch entry the admin added by hand, and a later decline leaves it`, add at the end:

```js
    expect(await batchLog('S1')).toEqual([]);
```

- Add a new test inside `describe('declineQrReprint', ...)`:

```js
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
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm run test:functions`
Expected: the three changed QR tests, the new decline test, the learner request test and the backfill test FAIL (missing fields, empty log). All others pass.

- [ ] **Step 3: Carry `requestedByName` into Recently approved**

`functions/src/lib/approvedCards.js`, replace `approvedCardEntry` with:

```js
export const approvedCardEntry = ({ requestId, schoolYear, approvedByName, requestedByName, approvedAt = FieldValue.serverTimestamp() }) =>
  ({ approvedAt, approvedByName: approvedByName || '', requestedByName: requestedByName || '', requestId, schoolYear });
```

`functions/src/handlers/learnerRequests.js` lines 379–380 become:

```js
          tx.set(db.doc(`${APPROVED_CARDS}/${studentRef.id}`), approvedCardEntry({ requestId: ref.id, schoolYear: request.schoolYear,
            approvedByName: actor.displayName, requestedByName: request.requestedByName }));
```

`functions/src/lib/approvedCardBackfill.js` lines 34–36 become:

```js
      await db.doc(`${APPROVED_CARDS}/${studentId}`).create(approvedCardEntry({
        requestId: targetId, schoolYear: request.schoolYear, approvedByName: request.decidedByName, requestedByName: request.requestedByName,
        approvedAt: request.decidedAt ?? at ?? Timestamp.now(),
      }));
```

- [ ] **Step 4: Log QR approvals and declines**

In `functions/src/handlers/qrReprints.js`:

a) Add to the imports:

```js
import { BATCH_LOG, batchLogEntry, batchOrigin } from '../../shared/idCardBatchLog.js';
import { isOfficialCardPrinted } from '../../shared/tempPass.js';
```

b) After the `notify` helper (line 30) add:

```js
// Saved batch history (spec 2026-12-06): a QR approval that adds the learner and a decline that takes them
// out are logged in the same transaction, like SIMS's own batch changes.
const actorName = (deps) => deps.profile?.name || '';
const sectionOf = (snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null);
const logBatch = (db, tx, deps, { event, schoolYear, studentId, student, section, origin }) =>
  tx.set(db.collection(BATCH_LOG).doc(), batchLogEntry({
    event, actor: deps.email, actorName: actorName(deps), at: FieldValue.serverTimestamp(), schoolYear,
    studentId, student, section, origin, reprint: isOfficialCardPrinted(student),
  }));
```

c) In `approveQrReprint` (it already has `deps` and `const { db, email } = deps;`), replace the read and the batch write:

```js
    const [student, enrollment, entry, sectionSnap] = await Promise.all([
      tx.get(db.doc(`students/${request.studentId}`)), tx.get(db.doc(`enrollments/${request.studentId}_${schoolYear}`)), tx.get(batchRef(db, request.studentId)),
      tx.get(db.doc(`sections/${request.sectionId}`)),
    ]);
```

and replace line 261:

```js
    if (!(entry.exists && !entry.data()?.requestId)) {
      const origin = { source: 'qr', approvedBy: actorName(deps) || email, requestedBy: request.requestedByName || '' };
      tx.set(batchRef(db, request.studentId), { addedAt: at, addedBy: email, addedByName: actorName(deps), requestId: id, ...origin });
      logBatch(db, tx, deps, { event: 'added', schoolYear, studentId: request.studentId, student: student.data() || null, section: sectionOf(sectionSnap), origin });
    }
```

d) In `declineQrReprint`, replace the read at line 278:

```js
    const [entrySnap, student, sectionSnap] = await Promise.all([
      tx.get(batchRef(db, request.studentId)), tx.get(db.doc(`students/${request.studentId}`)), tx.get(db.doc(`sections/${request.sectionId}`)),
    ]);
    const entry = entrySnap.data();
```

and replace line 281:

```js
    if (entry?.requestId === id) {
      tx.delete(batchRef(db, request.studentId));
      logBatch(db, tx, deps, { event: 'declined', schoolYear: request.schoolYear, studentId: request.studentId, student: student.data() || null,
        section: sectionOf(sectionSnap), origin: batchOrigin(entry) });
    }
```

(Every `tx.get` must still come before the first write in each transaction, so keep the comment `// Reads end here.` below the new reads.)

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npm --prefix functions test && npm run test:functions`
Expected: all PASS, including `qrPrintNotices.test.js` (batch deletes still trigger print notices the same way).

- [ ] **Step 6: Commit**

```bash
git add functions/src/lib/approvedCards.js functions/src/handlers/learnerRequests.js functions/src/lib/approvedCardBackfill.js functions/src/handlers/qrReprints.js functions/test/emulator/learnerRequests.test.js functions/test/emulator/approvedCardBackfill.test.js functions/test/emulator/qrReprints.test.js
git commit -m "feat: log QR approvals and declines in Saved batch history; keep who asked

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Two-year retention for the log

**Files:**
- Modify: `functions/src/handlers/scheduled.js:33` and after line 73, plus the `counts` object
- Test: `functions/test/emulator/scheduled.test.js:58-75`, `functions/test/emulator/guardianAudience.test.js` (no change expected; re-run)

**Interfaces:**
- Produces: `expireLinks` result gains `oldBatchLog: number`.

- [ ] **Step 1: Write the failing test**

In `functions/test/emulator/scheduled.test.js`, in `deletes old revoked links, old codes, old audit rows, dormant guardians`:

- after the `audit_log/old` set, add:

```js
    await db().doc('id_card_batch_log/old').set({ event: 'printed', at: ts(NOW.getTime() - 800 * DAY) });
    await db().doc('id_card_batch_log/recent').set({ event: 'printed', at: ts(NOW.getTime() - 100 * DAY) });
```

- after the `audit_log/old` expectation, add:

```js
    expect((await db().doc('id_card_batch_log/old').get()).exists).toBe(false);
    expect((await db().doc('id_card_batch_log/recent').get()).exists).toBe(true);
```

- change `const d = deps(); await expireLinks(d);` to `const d = deps(); const r = await expireLinks(d);` and add `expect(r.oldBatchLog).toBe(1);`.

In the zeroed-result test (line 74), the expectation becomes:

```js
    expect(r).toEqual({ expired: 0, seeded: 0, oldRevoked: 0, oldExpired: 0, oldCodes: 0, oldAudit: 0, oldBatchLog: 0, dormant: 0 });
```

- [ ] **Step 2: Run it to verify it fails**

Run: `firebase emulators:exec --only firestore,auth "npm --prefix functions run test:emulator -- test/emulator/scheduled.test.js"`
Expected: FAIL. `id_card_batch_log/old` still exists, and `oldBatchLog` is missing.

- [ ] **Step 3: Implement**

In `functions/src/handlers/scheduled.js`:

- line 33: `return { expired: 0, seeded: 0, oldRevoked: 0, oldExpired: 0, oldCodes: 0, oldAudit: 0, oldBatchLog: 0, dormant: 0 };`
- after the `oldAudit` line (73) add:

```js
  // Saved batch history (spec 2026-12-06) is kept as long as the audit log.
  const oldBatchLog = await deleteMatching(db, db.collection('id_card_batch_log').where('at', '<', ms(cut.auditBeforeMs)));
```

- `const counts = { expired, seeded, oldRevoked, oldExpired, oldCodes, oldAudit, oldBatchLog, dormant, audience };`
- In the comment above `expireLinks`, change `old audit rows;` to `old audit rows and Saved batch history;`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `firebase emulators:exec --only firestore,auth "npm --prefix functions run test:emulator -- test/emulator/scheduled.test.js test/emulator/guardianAudience.test.js"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add functions/src/handlers/scheduled.js functions/test/emulator/scheduled.test.js
git commit -m "feat: delete Saved batch history older than two years

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: History words and queries (no UI yet)

**Files:**
- Create: `src/lib/idCardBatchLog.js`, `src/lib/idCardBatchLog.test.js`
- Create: `src/data/idCardBatchLog.js`, `src/data/idCardBatchLog.test.js`

**Interfaces:**
- Consumes: `batchOrigin` (Task 1); `personText`, `whenText` from `src/lib/learnerRequests.js`; `manilaDate` from `shared/dates.js`.
- Produces:
  - `src/lib/idCardBatchLog.js`: `WAITING_TEXT`, `SEEDED_TEXT`, `EVENT_FILTERS: [key, label][]`, `RANGE_FILTERS: [key, label][]`, `eventLabel(event)`, `eventTone(event)`, `batchRowLine(batchEntry) → string`, `logDetails(logRow) → string`, `learnerSummary(rowsNewestFirst, inBatch: boolean) → string`, `historyRangeStart(range: 'today'|'7d'|'30d'|'year', nowMs) → number|null`.
  - `src/data/idCardBatchLog.js`: `BATCH_LOG_PAGE = 50`, `batchLogQuery({ schoolYear, studentId?, event?, fromMs?, after? })`, `fetchBatchLogPage(filters) → Promise<{ rows, last, more }>`.

- [ ] **Step 1: Write the failing tests**

Create `src/lib/idCardBatchLog.test.js`:

```js
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EVENT_FILTERS, RANGE_FILTERS, SEEDED_TEXT, WAITING_TEXT, batchRowLine, eventLabel, eventTone, historyRangeStart, learnerSummary, logDetails,
} from './idCardBatchLog.js';
import { whenText } from './learnerRequests.js';

const at = (ms) => ({ toMillis: () => ms });
const T0 = Date.parse('2026-12-06T09:14:00+08:00');

describe('Saved batch row line', () => {
  it('says who added a searched learner and when', () => {
    expect(batchRowLine({ addedBy: 'geths@bnhs.edu.ph', addedByName: 'Sir Geths', addedAt: at(T0), source: 'search' }))
      .toBe(`Added by SIR GETHS · ${whenText(T0)} · via search`);
  });
  it('adds who approved and who asked for a QR request', () => {
    expect(batchRowLine({ addedBy: 'a@b', addedByName: 'Sir Geths', addedAt: at(T0), source: 'qr', approvedBy: 'Sir Geths', requestedBy: 'Ms. Reyes' }))
      .toBe(`Added by SIR GETHS · ${whenText(T0)} · via QR request · approved by SIR GETHS · asked by MS. REYES`);
  });
  it('falls back to the email, treats an old entry with a requestId as a QR request, and skips a pending time', () => {
    expect(batchRowLine({ addedBy: 'a@b.ph', addedAt: null, requestId: 'Q1' })).toBe('Added by a@b.ph · via QR request');
    expect(batchRowLine({ addedBy: 'a@b.ph', addedAt: at(T0) })).toBe(`Added by a@b.ph · ${whenText(T0)}`);
    expect(batchRowLine(null)).toBe('Added by staff');
  });
  it('names the waiting status', () => {
    expect(WAITING_TEXT).toBe('Waiting to print');
  });
});

describe('History words', () => {
  it('labels and colours each event', () => {
    expect(['added', 'printed', 'removed', 'cleared', 'declined'].map(eventLabel)).toEqual(['Added', 'Printed', 'Removed', 'Cleared', 'Declined']);
    expect(['added', 'printed', 'removed', 'cleared', 'declined'].map(eventTone)).toEqual(['info', 'success', 'neutral', 'neutral', 'warning']);
    expect(EVENT_FILTERS.map(([k]) => k)).toEqual(['all', 'added', 'printed', 'removed', 'cleared', 'declined']);
    expect(RANGE_FILTERS.map(([, label]) => label)).toEqual(['Today', 'Last 7 days', 'Last 30 days', 'This school year']);
  });
  it('lists how the learner got there, the reprint flag and seeded rows', () => {
    expect(logDetails({ source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava', reprint: true, seeded: false }))
      .toBe('via Recently approved · approved by CLEO · asked by AVA · Reprint');
    expect(logDetails({ source: 'before', approvedBy: '', requestedBy: '', reprint: false, seeded: true })).toBe(SEEDED_TEXT);
    expect(SEEDED_TEXT).toBe('Recorded before history started');
  });
  it('sums up one learner from their newest entry', () => {
    const printed = { event: 'printed', actor: 'a@b.ph', actorName: 'Sir Geths', at: at(T0) };
    expect(learnerSummary([printed, { event: 'added' }], false)).toBe(`Printed by SIR GETHS on ${whenText(T0)}`);
    expect(learnerSummary([{ event: 'added' }], true)).toBe('In the batch — waiting to print');
    expect(learnerSummary([{ event: 'removed' }], false)).toBe('Not printed from the batch');
    expect(learnerSummary([], false)).toBe('Not printed from the batch');
  });
});

describe('historyRangeStart', () => {
  const now = Date.parse('2026-12-05T17:30:00Z'); // 01:30 on 6 Dec in Manila
  it('starts Today at Manila midnight', () => {
    expect(historyRangeStart('today', now)).toBe(Date.parse('2026-12-06T00:00:00+08:00'));
  });
  it('counts 7 and 30 days back, and leaves the school year open', () => {
    expect(historyRangeStart('7d', now)).toBe(now - 7 * 86_400_000);
    expect(historyRangeStart('30d', now)).toBe(now - 30 * 86_400_000);
    expect(historyRangeStart('year', now)).toBeNull();
  });
});

describe('indexes', () => {
  it('has the four id_card_batch_log indexes the History view needs', () => {
    const { indexes } = JSON.parse(readFileSync(new URL('../../firestore.indexes.json', import.meta.url), 'utf8'));
    const field = (fieldPath, order = 'ASCENDING') => ({ fieldPath, order });
    for (const fields of [
      [field('schoolYear'), field('at', 'DESCENDING')],
      [field('schoolYear'), field('event'), field('at', 'DESCENDING')],
      [field('studentId'), field('at', 'DESCENDING')],
      [field('studentId'), field('event'), field('at', 'DESCENDING')],
    ]) expect(indexes).toContainEqual({ collectionGroup: 'id_card_batch_log', queryScope: 'COLLECTION', fields });
  });
});
```

Create `src/data/idCardBatchLog.test.js`:

```js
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
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/lib/idCardBatchLog.test.js src/data/idCardBatchLog.test.js`
Expected: FAIL, modules not found. (The index test passes once the modules exist, because Task 3 added the indexes.)

- [ ] **Step 3: Implement**

Create `src/lib/idCardBatchLog.js`:

```js
import { batchOrigin } from '../../shared/idCardBatchLog.js';
import { manilaDate } from '../../shared/dates.js';
import { personText, whenText } from './learnerRequests.js';

// Words for Saved batch history (spec 2026-12-06). The data lives in id_card_batch_log; this only phrases it.
const DAY = 86_400_000;
const millis = (at) => at?.toMillis?.() ?? null;
const who = (name, email) => personText(name || email) || 'staff';

export const WAITING_TEXT = 'Waiting to print';
export const SEEDED_TEXT = 'Recorded before history started';
const SOURCE_TEXT = Object.freeze({ search: 'via search', approved: 'via Recently approved', qr: 'via QR request', before: '' });
const EVENTS = Object.freeze({
  added: ['Added', 'info'], printed: ['Printed', 'success'], removed: ['Removed', 'neutral'], cleared: ['Cleared', 'neutral'], declined: ['Declined', 'warning'],
});

export const EVENT_FILTERS = Object.freeze([['all', 'All'], ...Object.entries(EVENTS).map(([k, [label]]) => [k, label])]);
export const RANGE_FILTERS = Object.freeze([['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['year', 'This school year']]);
export const eventLabel = (event) => EVENTS[event]?.[0] || event;
export const eventTone = (event) => EVENTS[event]?.[1] || 'neutral';

const originParts = ({ source, approvedBy, requestedBy }) => [
  SOURCE_TEXT[source] || '',
  approvedBy ? `approved by ${personText(approvedBy)}` : '',
  requestedBy ? `asked by ${personText(requestedBy)}` : '',
];

// The second line under a Saved batch learner. `entry` is their id_card_batch document.
export const batchRowLine = (entry) =>
  [`Added by ${who(entry?.addedByName, entry?.addedBy)}`, whenText(millis(entry?.addedAt)), ...originParts(batchOrigin(entry))]
    .filter(Boolean).join(' · ');

// The details column of one history row.
export const logDetails = (row) =>
  [...originParts(row), row.reprint ? 'Reprint' : '', row.seeded ? SEEDED_TEXT : ''].filter(Boolean).join(' · ');

// One learner's status at a glance, from their history newest first.
export function learnerSummary(rows, inBatch) {
  const latest = rows[0];
  if (latest?.event === 'printed') return `Printed by ${who(latest.actorName, latest.actor)} on ${whenText(millis(latest.at))}`;
  return inBatch ? 'In the batch — waiting to print' : 'Not printed from the batch';
}

// The earliest time a When filter shows, or null for the whole school year.
export function historyRangeStart(range, nowMs) {
  if (range === 'today') return Date.parse(`${manilaDate(new Date(nowMs))}T00:00:00+08:00`);
  if (range === '7d') return nowMs - 7 * DAY;
  if (range === '30d') return nowMs - 30 * DAY;
  return null;
}
```

Create `src/data/idCardBatchLog.js`:

```js
import { collection, getDocs, limit, orderBy, query, startAfter, where, Timestamp } from 'firebase/firestore';
import { db } from '../firebase.js';
import { BATCH_LOG } from '../../shared/idCardBatchLog.js';

// Saved batch › History reads (spec 2026-12-06), one page at a time, newest first. A picked learner reads
// their whole timeline across school years; otherwise the current school year, from an optional start time.
// Each shape has its index in firestore.indexes.json.
export const BATCH_LOG_PAGE = 50;

export function batchLogQuery({ schoolYear, studentId = null, event = null, fromMs = null, after = null }) {
  const parts = [collection(db, BATCH_LOG)];
  parts.push(studentId ? where('studentId', '==', studentId) : where('schoolYear', '==', schoolYear));
  if (event) parts.push(where('event', '==', event));
  if (fromMs != null) parts.push(where('at', '>=', Timestamp.fromMillis(fromMs)));
  parts.push(orderBy('at', 'desc'));
  if (after) parts.push(startAfter(after));
  parts.push(limit(BATCH_LOG_PAGE));
  return query(...parts);
}

export async function fetchBatchLogPage(filters) {
  const snap = await getDocs(batchLogQuery(filters));
  return { rows: snap.docs.map((d) => ({ id: d.id, ...d.data() })), last: snap.docs.at(-1) ?? null, more: snap.size === BATCH_LOG_PAGE };
}
```

- [ ] **Step 4: Run them to verify they pass**

Run: `npx vitest run src/lib/idCardBatchLog.test.js src/data/idCardBatchLog.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/idCardBatchLog.js src/lib/idCardBatchLog.test.js src/data/idCardBatchLog.js src/data/idCardBatchLog.test.js
git commit -m "feat: words and page queries for Saved batch history

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Saved batch rows, Reprint badge and the History view

**Files:**
- Create: `src/pages/idCards/BatchHistoryView.jsx`
- Modify: `src/pages/idCards/SavedBatchTab.jsx` (whole file below; includes Task 2's call-site changes)

**Interfaces:**
- Consumes: Task 2's data functions; Task 6's `WAITING_TEXT`, `batchRowLine`, `EVENT_FILTERS`, `RANGE_FILTERS`, `eventLabel`, `eventTone`, `historyRangeStart`, `learnerSummary`, `logDetails`, `fetchBatchLogPage`; `Badge`, `Btn`, `Card`, `EmptyState`, `Field`, `Inp`, `Sel` from `src/components/ui.jsx`; the `.sims-segmented` / `.sims-segment` styles from `src/registrar.css`.
- Produces: `<BatchHistoryView enrolled schoolYear batchIds />`.

- [ ] **Step 1: Create the History view**

Create `src/pages/idCards/BatchHistoryView.jsx`:

```jsx
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Badge, Btn, Card, EmptyState, Field, Inp, Sel } from '../../components/ui.jsx';
import { fetchBatchLogPage } from '../../data/idCardBatchLog.js';
import { EVENT_FILTERS, RANGE_FILTERS, eventLabel, eventTone, historyRangeStart, learnerSummary, logDetails } from '../../lib/idCardBatchLog.js';
import { personText, whenText } from '../../lib/learnerRequests.js';
import { buildLearnerIndex, searchLearners } from '../../lib/search.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';

const SEARCH_LIMIT = 8;
const sectionLabel = (s) => `Grade ${s.gradeLevel} - ${s.name}${s.strand ? ` · ${s.strand}` : ''}`;
const row = { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13, flexWrap: 'wrap' };
const millis = (at) => at?.toMillis?.() ?? null;
const EMPTY_PAGE = { rows: [], last: null, more: false };

// Saved batch › History (spec 2026-12-06): every add, removal, clear, print and decline, newest first.
// Picking a learner shows their whole timeline; the When filter applies only to everyone.
export default function BatchHistoryView({ enrolled, schoolYear, batchIds }) {
  const [query, setQuery] = useState('');
  const [learner, setLearner] = useState(null);
  const [event, setEvent] = useState('all');
  const [range, setRange] = useState('year');
  const [page, setPage] = useState(EMPTY_PAGE);
  const [status, setStatus] = useState({ loading: true, error: '' });

  const searchIndex = useMemo(() => buildLearnerIndex(enrolled, (e) => e.student), [enrolled]);
  const searchQuery = useDeferredValue(query);
  const results = useMemo(() => (!learner && searchQuery.trim()
    ? searchLearners(searchIndex, searchQuery, { includeLrn: true, limit: SEARCH_LIMIT }) : []), [searchIndex, searchQuery, learner]);

  const filters = useMemo(() => ({
    schoolYear,
    studentId: learner?.student.id ?? null,
    event: event === 'all' ? null : event,
    fromMs: learner ? null : historyRangeStart(range, Date.now()),
  }), [schoolYear, learner, event, range]);

  useEffect(() => {
    let live = true;
    setStatus({ loading: true, error: '' });
    fetchBatchLogPage(filters).then(
      (next) => { if (live) { setPage(next); setStatus({ loading: false, error: '' }); } },
      (error) => { if (live) { setPage(EMPTY_PAGE); setStatus({ loading: false, error: error.message }); } },
    );
    return () => { live = false; };
  }, [filters]);

  const loadMore = async () => {
    setStatus({ loading: true, error: '' });
    try {
      const next = await fetchBatchLogPage({ ...filters, after: page.last });
      setPage((prev) => ({ rows: [...prev.rows, ...next.rows], last: next.last ?? prev.last, more: next.more }));
      setStatus({ loading: false, error: '' });
    } catch (error) {
      setStatus({ loading: false, error: error.message });
    }
  };

  const pick = (entry) => { setLearner(entry); setQuery(''); };
  const showSummary = learner && event === 'all' && !status.loading && !status.error;

  return (
    <>
      <Card style={{ padding: 20, marginBottom: 16, display: 'grid', gap: 12 }}>
        {learner ? (
          <div style={{ ...row, fontSize: 14 }}>
            <span style={{ flex: 1 }}>
              <strong>{fullName(learner.student)}</strong>{' '}
              <span style={{ ...T.num, color: T.inkMuted }}>{learner.student.lrn}</span>{' '}
              <span style={{ color: T.inkMuted }}>· {sectionLabel(learner.section)}</span>
            </span>
            <Btn variant="ghost" onClick={() => setLearner(null)} aria-label="Show everyone">×</Btn>
          </div>
        ) : (
          <Field label="Learner">
            <Inp value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or LRN" />
          </Field>
        )}
        {results.length > 0 && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {results.map((entry) => (
              <li key={entry.student.id} style={row}>
                <span style={{ flex: 1 }}>
                  <strong>{fullName(entry.student)}</strong>{' '}
                  <span style={{ ...T.num, color: T.inkMuted }}>{entry.student.lrn}</span>{' '}
                  <span style={{ color: T.inkMuted }}>· {sectionLabel(entry.section)}</span>
                </span>
                <Btn variant="ghost" onClick={() => pick(entry)} aria-label={`Show history for ${fullName(entry.student)}`}>Show</Btn>
              </li>
            ))}
          </ul>
        )}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Field label="Event">
            <Sel value={event} onChange={(e) => setEvent(e.target.value)}>
              {EVENT_FILTERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Sel>
          </Field>
          {!learner && (
            <Field label="When">
              <Sel value={range} onChange={(e) => setRange(e.target.value)}>
                {RANGE_FILTERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </Sel>
            </Field>
          )}
        </div>
      </Card>

      <Card style={{ padding: 16 }}>
        {showSummary && (
          <p role="status" style={{ margin: '0 0 8px', fontWeight: 600 }}>{learnerSummary(page.rows, batchIds.has(learner.student.id))}</p>
        )}
        {status.error && <p role="alert" style={{ margin: '0 0 8px' }}>Could not load the history: {status.error}</p>}
        {page.rows.length === 0 && !status.loading && !status.error ? (
          <EmptyState title="No batch history for these filters." />
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {page.rows.map((r) => (
              <li key={r.id} style={{ ...row, alignItems: 'flex-start', padding: '8px 0' }}>
                <Badge tone={eventTone(r.event)}>{eventLabel(r.event)}</Badge>
                <span style={{ flex: 1 }}>
                  <strong>{r.name || 'Learner record not found'}</strong>{' '}
                  <span style={{ ...T.num, color: T.inkMuted, fontSize: 12 }}>{r.lrn || r.studentId}</span>
                  {r.sectionLabel && <span style={{ color: T.inkMuted }}> · {r.sectionLabel}</span>}
                  <span style={{ display: 'block', color: T.inkMuted, fontSize: 12 }}>
                    {[`By ${personText(r.actorName || r.actor) || 'staff'}`, logDetails(r)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span style={{ ...T.num, color: T.inkMuted, fontSize: 12 }}>{whenText(millis(r.at))}</span>
              </li>
            ))}
          </ul>
        )}
        {status.loading && <p role="status" style={{ margin: '8px 0 0', color: T.inkMuted, fontSize: 13 }}>Loading…</p>}
        {page.more && !status.loading && <Btn variant="ghost" onClick={loadMore}>Load more</Btn>}
      </Card>
    </>
  );
}
```

- [ ] **Step 2: Replace SavedBatchTab with the final version**

Replace `src/pages/idCards/SavedBatchTab.jsx` with:

```jsx
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { usePrintReadiness } from '../../hooks/usePrintReadiness.js';
import { useAsyncAction } from '../../hooks/useAsyncAction.js';
import { ActionFeedback, Badge, Btn, Inp, Field, Card, EmptyState, Confirm } from '../../components/ui.jsx';
import IdCardsPrintSheets from '../../components/IdCardsPrintable.jsx';
import { useIdCardPrintConfirm } from '../../components/IdCardPrintConfirm.jsx';
import { addToIdCardBatch, removeFromIdCardBatch, clearIdCardBatch, markBatchPrinted } from '../../data/idCards.js';
import { enrolledEntries, buildBatchView, groupBySection, isIdCardPrinted, sheetFillLabel, sectionColorMap } from '../../lib/idCardQueue.js';
import { WAITING_TEXT, batchRowLine } from '../../lib/idCardBatchLog.js';
import { buildLearnerIndex, searchLearners } from '../../lib/search.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';
import BatchHistoryView from './BatchHistoryView.jsx';

const sectionLabel = (s) => `Grade ${s.gradeLevel} - ${s.name}${s.strand ? ` · ${s.strand}` : ''}`;
const SEARCH_LIMIT = 8;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const row = { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13, flexWrap: 'wrap' };
const subline = { display: 'block', color: T.inkMuted, fontSize: 12 };
// "Reprint": a card was printed for this LRN before (spec 2026-12-06). It used to read "Printed".
const Reprint = ({ student }) => (isIdCardPrinted(student) ? <Badge tone="accent">Reprint</Badge> : null);

export default function SavedBatchTab({ me, students, enrollments, sections, schoolYear, batchDocs }) {
  const [view, setView] = useState('batch');
  const enrolled = useMemo(() => enrolledEntries({ students, enrollments, sections, schoolYear }),
    [students, enrollments, sections, schoolYear]);
  const { printable, notPrintable } = useMemo(() => buildBatchView({ batchDocs, enrolled, students }),
    [batchDocs, enrolled, students]);
  const batchIds = useMemo(() => new Set(batchDocs.map((d) => d.id)), [batchDocs]);
  const groups = useMemo(() => groupBySection(printable), [printable]);
  const sectionColors = useMemo(() => sectionColorMap(printable), [printable]);
  const printableStudents = useMemo(() => printable.map((e) => e.student), [printable]);

  // Each batch learner as the history needs them: who they are, their section, and their batch entry.
  const docById = useMemo(() => new Map(batchDocs.map((d) => [d.id, d])), [batchDocs]);
  const items = useMemo(() => new Map([
    ...printable.map(({ student, section }) => [student.id, { studentId: student.id, student, section, entry: docById.get(student.id) || null }]),
    ...notPrintable.map(({ id, student }) => [id, { studentId: id, student, section: null, entry: docById.get(id) || null }]),
  ]), [printable, notPrintable, docById]);
  const itemOf = (student) => items.get(student.id) || { studentId: student.id, student, section: null, entry: null };

  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const action = useAsyncAction();
  const searchIndex = useMemo(() => buildLearnerIndex(enrolled, (e) => e.student), [enrolled]);
  const searchQuery = useDeferredValue(query);
  const results = useMemo(() => (searchQuery.trim()
    ? searchLearners(searchIndex, searchQuery, { includeLrn: true, limit: SEARCH_LIMIT, accept: (e) => !batchIds.has(e.student.id) })
    : []), [searchIndex, batchIds, searchQuery]);

  const markPrinted = (printed, who) => markBatchPrinted(printed.map(itemOf), who, schoolYear);
  const { printAndConfirm, confirmDialog, notice } = useIdCardPrintConfirm(me, { mark: markPrinted, adviserNotice: { sections, enrollments, schoolYear } });
  const printRoot = useRef(null);
  const printKey = printable.map((e) => e.student.id + e.student.lrn + e.section.id).join(',');
  const printReady = usePrintReadiness(printRoot, printKey, printable.length);
  const fill = sheetFillLabel(printable.length);

  const add = (entry) => { setQuery(''); action.run('add', () => addToIdCardBatch(entry, me, schoolYear)); };
  const remove = (id) => action.run('remove', () => removeFromIdCardBatch(items.get(id), me, schoolYear));

  return (
    <>
      <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
        <div role="tablist" aria-label="Saved batch view" className="sims-segmented" style={{ marginBottom: 16 }}>
          <button type="button" role="tab" aria-selected={view === 'batch'} className="sims-segment" onClick={() => setView('batch')}>
            Batch <span className="sims-segment-count">{batchDocs.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={view === 'history'} className="sims-segment" onClick={() => setView('history')}>History</button>
        </div>

        {view === 'history' ? <BatchHistoryView enrolled={enrolled} schoolYear={schoolYear} batchIds={batchIds} /> : (
          <>
            <Card style={{ padding: 20, marginBottom: 16 }}>
              <ActionFeedback action={action} />
              {notice}
              <Field label="Add a learner">
                <Inp value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or LRN" />
              </Field>
              {results.length > 0 && (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {results.map((entry) => (
                    <li key={entry.student.id} style={row}>
                      <span style={{ flex: 1 }}>
                        <strong>{fullName(entry.student)}</strong>{' '}
                        <span style={{ ...T.num, color: T.inkMuted }}>{entry.student.lrn}</span>{' '}
                        <span style={{ color: T.inkMuted }}>· {sectionLabel(entry.section)}</span>
                      </span>
                      <Reprint student={entry.student} />
                      <Btn variant="ghost" disabled={action.busy} onClick={() => add(entry)} aria-label={`Add ${fullName(entry.student)}`}>Add</Btn>
                    </li>
                  ))}
                </ul>
              )}
              {searchQuery.trim() && results.length === 0 && (
                <p style={{ margin: 0, color: T.inkMuted, fontSize: 13 }}>No other enrolled learner matches “{searchQuery.trim()}”.</p>
              )}
            </Card>

            {batchDocs.length === 0 ? (
              <Card style={{ padding: 20 }}>
                <EmptyState title="The batch is empty" hint="Search above to add learners whose cards still need printing." />
              </Card>
            ) : (
              <>
                <Card style={{ position: 'sticky', top: 0, zIndex: 1, padding: '12px 20px', marginBottom: 12, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600 }}>{fill || 'Nothing in the batch can print yet'}</span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Btn variant="ghost" disabled={action.busy} onClick={() => setConfirmClear(true)}>Clear batch</Btn>
                    <Btn disabled={printable.length === 0 || !printReady} onClick={() => printAndConfirm(printableStudents)}>
                      {printable.length === 0 || printReady ? 'Print' : 'Preparing QR codes…'}
                    </Btn>
                  </div>
                </Card>

                {groups.map(({ section, entries }) => (
                  <Card key={section.id} style={{ padding: 16, marginBottom: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span aria-hidden="true" title="Card border color when printed" style={{ width: 14, height: 14, borderRadius: 3, border: `3px solid ${sectionColors.get(section.id)}`, boxSizing: 'border-box', flex: 'none' }} />
                      {sectionLabel(section)} · {entries.length}
                    </div>
                    <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
                      {entries.map(({ student }) => (
                        <li key={student.id} style={row}>
                          <span style={{ flex: 1 }}>{fullName(student)}{' '}
                            <span style={{ ...T.num, color: T.inkMuted, fontSize: 12 }}>{student.lrn}</span>
                            <span style={subline}>{batchRowLine(docById.get(student.id))}</span></span>
                          <Badge tone="info">{WAITING_TEXT}</Badge>
                          <Reprint student={student} />
                          <Btn variant="ghost" disabled={action.busy} onClick={() => remove(student.id)} aria-label={`Remove ${fullName(student)}`}>Remove</Btn>
                        </li>
                      ))}
                    </ul>
                  </Card>
                ))}

                {notPrintable.length > 0 && (
                  <Card style={{ padding: 16, marginBottom: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>Not enrolled — won't print · {notPrintable.length}</div>
                    <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
                      {notPrintable.map(({ id, student }) => {
                        const name = student ? fullName(student) : 'Learner record not found';
                        return (
                          <li key={id} style={row}>
                            <span style={{ flex: 1, color: T.inkMuted }}>{name}{' '}
                              <span style={{ ...T.num, fontSize: 12 }}>{student?.lrn || id}</span>
                              <span style={subline}>{batchRowLine(docById.get(id))}</span></span>
                            <Btn variant="ghost" disabled={action.busy} onClick={() => remove(id)} aria-label={`Remove ${name}`}>Remove</Btn>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                )}
              </>
            )}
          </>
        )}
      </div>

      {printable.length > 0 && <div ref={printRoot}><IdCardsPrintSheets entries={printable} printOnly sectionCoded /></div>}
      {confirmDialog}
      {confirmClear && (
        <Confirm
          title="Clear the batch?"
          label="Clear batch"
          message={`Remove all ${plural(batchDocs.length, 'learner', 'learners')} from the batch? Nothing is marked printed.`}
          onYes={async () => { await clearIdCardBatch([...items.values()], me, schoolYear); setConfirmClear(false); }}
          onNo={() => setConfirmClear(false)}
        />
      )}
    </>
  );
}
```

- [ ] **Step 3: Build and run the SIMS tests**

Run: `npm test && npm run build`
Expected: all PASS; the build succeeds.

- [ ] **Step 4: Check it in a browser against the emulators**

Follow the project memory note "Emulator browser check" (demo project, App Check placeholder, alternate ports). Start the Firestore, Auth and Functions emulators plus the SIMS dev server, sign in as a seeded admin, open ID Cards › Saved batch, and confirm:
1. Each batch row shows `Waiting to print`, a `Reprint` badge only for learners with a card for their current LRN, and a line like `Added by … · <date> · via search`.
2. Adding through search, removing, clearing and printing (answer **Yes, mark as printed**) each create one entry in `id_card_batch_log` (Emulator UI › Firestore).
3. **History** lists them newest first with the right badges, *By* names and details. The Event and When filters narrow the list. Picking a learner shows their timeline and summary line. **Load more** appears after 50 rows.
4. Answering **No, don't mark** after Print adds nothing to the log.
5. Light and dark themes both read clearly. Take one screenshot of each view for the PR.

Tell any subagent that starts a server to stop only its own process (never kill `node` by name).

- [ ] **Step 5: Commit**

```bash
git add src/pages/idCards/BatchHistoryView.jsx src/pages/idCards/SavedBatchTab.jsx
git commit -m "feat: Saved batch rows show who added them; History view; Reprint badge

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: One-time seed of past data

**Files:**
- Create: `functions/src/lib/batchLogSeed.js`
- Create: `functions/scripts/seedBatchLog.mjs`
- Test: `functions/test/emulator/batchLogSeed.test.js`

**Interfaces:**
- Consumes: `BATCH_LOG`, `batchLogEntry`, `batchOrigin` (Task 1).
- Produces: `seedBatchLog(db, { apply = false }) → Promise<{ added: string[], printed: string[], skipped: { studentId, kind, reason }[] }>`. Document ids `seed_added_{studentId}` and `seed_printed_{studentId}`.

- [ ] **Step 1: Write the failing test**

Create `functions/test/emulator/batchLogSeed.test.js`:

```js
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `firebase emulators:exec --only firestore,auth "npm --prefix functions run test:emulator -- test/emulator/batchLogSeed.test.js"`
Expected: FAIL, `Cannot find module '../../src/lib/batchLogSeed.js'`.

- [ ] **Step 3: Implement**

Create `functions/src/lib/batchLogSeed.js`:

```js
import { BATCH_LOG, batchLogEntry, batchOrigin } from '../../shared/idCardBatchLog.js';

const BEFORE = Object.freeze({ source: 'before', approvedBy: '', requestedBy: '' });

// One-time (spec 2026-12-06): Saved batch history for what happened before it existed. Each learner in the
// batch now gets an 'added' entry from their batch entry, and each learner with a printed card gets a
// 'printed' entry for their latest print. Older prints and past removals were never recorded. Fixed ids and
// create() make a second run add nothing. Entries are filed under the current school year.
export async function seedBatchLog(db, { apply = false } = {}) {
  const schoolYear = (await db.doc('settings/app').get()).data()?.currentSchoolYear;
  if (!schoolYear) throw new Error('settings/app.currentSchoolYear is not set.');
  const result = { added: [], printed: [], skipped: [] };

  const sectionOf = async (studentId) => {
    const enrollment = (await db.doc(`enrollments/${studentId}_${schoolYear}`).get()).data();
    if (enrollment?.status !== 'enrolled' || !enrollment.sectionId) return null;
    const section = await db.doc(`sections/${enrollment.sectionId}`).get();
    return section.exists ? { id: section.id, ...section.data() } : null;
  };
  const write = async (kind, studentId, entry) => {
    const ref = db.collection(BATCH_LOG).doc(`seed_${kind}_${studentId}`);
    if ((await ref.get()).exists) { result.skipped.push({ studentId, kind, reason: 'Already seeded.' }); return; }
    if (apply) await ref.create(entry);
    result[kind].push(studentId);
  };

  for (const doc of (await db.collection('id_card_batch').get()).docs) {
    const entry = doc.data();
    if (!entry.addedAt) { result.skipped.push({ studentId: doc.id, kind: 'added', reason: 'No added time.' }); continue; }
    const student = (await db.doc(`students/${doc.id}`).get()).data() || null;
    await write('added', doc.id, batchLogEntry({
      event: 'added', actor: entry.addedBy || '', at: entry.addedAt, schoolYear, studentId: doc.id, student,
      section: await sectionOf(doc.id), origin: batchOrigin(entry), seeded: true,
    }));
  }

  for (const doc of (await db.collection('students').get()).docs) {
    const card = doc.data().idCard;
    if (!card?.printedAt) continue;
    await write('printed', doc.id, batchLogEntry({
      event: 'printed', actor: card.printedBy || '', at: card.printedAt, schoolYear, studentId: doc.id, student: doc.data(), lrn: card.lrn,
      section: await sectionOf(doc.id), origin: BEFORE, seeded: true,
    }));
  }
  return result;
}
```

Create `functions/scripts/seedBatchLog.mjs`:

```js
// One-time Saved batch history seed (spec 2026-12-06). Dry-run by default; uses Application Default
// Credentials for live Firestore.
// node functions/scripts/seedBatchLog.mjs <projectId> [--apply]
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { seedBatchLog } from '../src/lib/batchLogSeed.js';

const [projectId, flag, ...extra] = process.argv.slice(2);
if (!projectId || projectId.startsWith('-') || (flag && flag !== '--apply') || extra.length) {
  console.error('Usage: node functions/scripts/seedBatchLog.mjs <projectId> [--apply]');
  process.exit(1);
}
const app = initializeApp({ projectId });
const db = getFirestore(app);
try {
  const result = await seedBatchLog(db, { apply: flag === '--apply' });
  console.log(JSON.stringify({ projectId, mode: flag === '--apply' ? 'apply' : 'dry-run', emulator: Boolean(process.env.FIRESTORE_EMULATOR_HOST),
    added: result.added.length, printed: result.printed.length, skipped: result.skipped }, null, 2));
} catch (error) {
  console.error(`Seed failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await db.terminate();
  await deleteApp(app);
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `firebase emulators:exec --only firestore,auth "npm --prefix functions run test:emulator -- test/emulator/batchLogSeed.test.js"`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add functions/src/lib/batchLogSeed.js functions/scripts/seedBatchLog.mjs functions/test/emulator/batchLogSeed.test.js
git commit -m "feat: one-time seed of Saved batch history from existing records

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Full verification and pull request

**Files:** none new.

- [ ] **Step 1: Run every suite**

Run: `npm run test:all && npm run build`
Expected: SIMS, functions, Parent, rules and functions-emulator suites all PASS, and the build succeeds. If any suite fails, stop and fix it before going on. Never skip or weaken a test.

- [ ] **Step 2: Check nothing else calls the old signatures**

Run: `git grep -n "addToIdCardBatch\|removeFromIdCardBatch\|clearIdCardBatch\|markBatchPrinted\|addApprovedToBatch" -- src tests`
Expected: only `src/data/idCards.js`, `src/data/idCards.test.js`, `SavedBatchTab.jsx` and `RecentlyApprovedTab.jsx`, all using the new signatures.

- [ ] **Step 3: Push and open the PR**

Push the branch and open a PR against `master` titled "Saved batch history: who added, who approved, printed status". The body should:
- link the spec and this plan
- include the Task 7 screenshots
- list the release order from the spec (rules + indexes and wait for the build → `node functions/scripts/seedBatchLog.mjs bnhs-sims` dry run, then `--apply`, BEFORE anything else goes live so nothing is logged twice → functions `approveQrReprintFn`, `declineQrReprintFn`, the learner request resolver, the nightly `expireLinks` job → SIMS hosting from the release tree with the reCAPTCHA key check → deployment record under `docs/audits/deployments/`), and the unsafe orders (SIMS before the rules breaks add/remove/clear/print for every admin)
- say that the Parent App is unchanged
- end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`

Deployment is a separate step the user runs after merge.
