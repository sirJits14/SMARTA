# QR Code on its way — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop advisers from filing a QR request for a learner whose card is already queued in SIMS (Recently approved or Saved batch). Show that card in the adviser's Sent requests as "Waiting for print", then as "QR Code printing is done", and tell the printing Admin that the advisers will be told.

**Architecture:** The adviser's QR callables read `id_card_batch` and `id_card_approved` live, to block queued learners and build "Waiting for print" rows. Two new Firestore delete triggers notice when a queue entry leaves because the card printed. Each print writes one server-only `qr_print_notices` record plus an inbox item for the section adviser. The Parent sheet shows those records as "done" rows. SIMS adds one line and a summary to the existing Mark as printed box. PR #98 (Recently approved) is merged in first, because this builds on its `id_card_approved` collection.

**Tech Stack:** React (SIMS, Parent App), Firebase Functions v2 (Node, `firebase-admin`), Firestore rules, Vitest (unit, rules emulator, functions emulator).

**Spec:** [docs/superpowers/specs/2026-12-05-qr-queued-waiting-for-print-design.md](../specs/2026-12-05-qr-queued-waiting-for-print-design.md)

## Global Constraints

- **Parent App text, copied exactly:**
  - "QR Code on its way" (blocker);
  - "Waiting for print" (chip);
  - "Added by the ID office — no need to request." (row line);
  - "QR Code printing is done" (chip, for both done rows and printed real requests).
- **SIMS text, copied exactly:**
  - "Their advisers will see QR Code printing is done in the Parent App." (Mark as printed box);
  - "Printed. N advisers will be told." and "M learners have no adviser in the Parent App." (after Yes).
- **Queued** means an `id_card_batch/{studentId}` or `id_card_approved/{studentId}` document exists.
- **Access:** `qr_print_notices` is server-only; rules deny every client read and write.
- **Index:** no new composite index. Adviser queries use equality filters only.
- **Unchanged:** the SIMS QR requests tab (`listQrReprintRequestsFn`) and By section printing.
- **Commits:** every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Worktree setup:** never run `npm install` in this worktree. Use junctions (Task 0).
- **Deploys:** none in this plan. Release is a separate, user-run step (see the end of this plan).

## File map

| File | Change |
|---|---|
| (merge) PR #98 files | `functions/src/lib/approvedCards.js`, `approvedCardBackfill.js`, `learnerRequests.js`, `src/data/idCards.js`, `src/pages/idCards/RecentlyApprovedTab.jsx`, `tests/rules/idCardApproved.test.js`, … |
| `firestore.rules` | Merge conflict (keep both blocks); add `qr_print_notices` |
| `src/lib/idCardQueue.js` (+ test) | Merge conflict (keep both); add `adviserNoticeSummary`, `adviserNoticeText`, `ADVISER_NOTICE_LINE` |
| `src/pages/IDCardsPage.jsx` | Merge conflict: master structure + Recently approved tab, as live |
| `shared/qrReprints.js` (+ test) | `qrReprintBlocker` gains `queued` |
| `functions/src/handlers/qrReprints.js` | Read the queue in `getQrReprintRequests` and `requestQrReprints`; done rows |
| `functions/src/handlers/qrPrintNotices.js` | **New**: `notePrintedFromQueue` |
| `functions/index.js` | Two delete triggers |
| `functions/test/emulator/qrReprints.test.js` | Queue tests |
| `functions/test/emulator/qrPrintNotices.test.js` | **New** |
| `tests/rules/qrReprints.test.js` | `qr_print_notices` closed |
| `parent/src/strings.js` | New strings |
| `parent/src/lib/qrReprints.js` (+ test) | Blocker and status labels, row detail |
| `parent/src/lib/school.js` (+ test) | `qr_card_printed` inbox items open `/school` |
| `parent/src/screens/school/QrReprintSheet.jsx` (+ test) | Queued / done rows |
| `src/components/IdCardPrintConfirm.jsx` | `adviserNotice` option, notice line |
| `src/pages/idCards/SavedBatchTab.jsx`, `RecentlyApprovedTab.jsx` | Pass `adviserNotice`, render notice |

---

### Task 0: Worktree dependencies

**Files:** none tracked (all three paths are gitignored).

- [ ] **Step 1: Junction node_modules to the main checkout** (PowerShell, from the worktree root)

```powershell
$main = (Resolve-Path ..\..\..).Path
foreach ($p in @('node_modules','functions\node_modules','parent\node_modules')) {
  if (Test-Path $p) { cmd /c rmdir "$p" }
  New-Item -ItemType Junction -Path $p -Target (Join-Path $main $p) | Out-Null
}
```

If the root `node_modules` is a real folder holding only `.vite`, remove it with `Remove-Item -Recurse -Force node_modules` first.

- [ ] **Step 2: Smoke-run the test suites**

Run: `npx vitest run src/lib/idCardQueue.test.js` and `npm --prefix parent test -- src/lib/qrReprints.test.js`
Expected: both PASS.

---

### Task 1: Merge PR #98 (Recently approved) into this branch

**Files:**
- Merge: `origin/claude/student-approval-qr-printing-04f9fa`
- Resolve: `firestore.rules`, `src/lib/idCardQueue.js`, `src/lib/idCardQueue.test.js`, `src/pages/IDCardsPage.jsx`

**Interfaces:**
- Produces:
  - `id_card_approved/{studentId}` `{ approvedAt, approvedByName, requestId, schoolYear }`, written by `resolveLearnerRequestFn` on approval;
  - `markBatchPrinted` / `markIdCardsPrinted` / `addApprovedToBatch` / `dismissApproved` in `src/data/idCards.js` (each print also deletes the approved entry);
  - `RecentlyApprovedTab` with props `{ me, students, enrollments, sections, schoolYear, approvedDocs }`.

- [ ] **Step 1: Start the merge**

```bash
git fetch origin
git merge --no-ff origin/claude/student-approval-qr-printing-04f9fa
```
Expected: CONFLICT in the 4 files above. Every other file auto-merges.

- [ ] **Step 2: Resolve `firestore.rules`.** Keep both sides, master's block first:

```
    // Temporary ID passes (spec 2026-11-27). Functions write them.
    match /temp_passes/{studentId} {
      allow read: if isAdmin() || isLogistic() || coordinatorMayReadPass() || (isKiosk() && resource.data.status == 'active');
      allow write: if false;
    }
    // Recently approved new learners (plan 2026-10-30): only the server creates them; admins read and dismiss.
    match /id_card_approved/{studentId} { allow read, delete: if isAdmin(); }
```

- [ ] **Step 3: Resolve `src/lib/idCardQueue.js`.** Keep both imports:

```js
import { isOfficialCardPrinted } from '../../shared/tempPass.js';
import { personText, whenText } from './learnerRequests.js';
```
For the second conflict, keep master's block (`SECTION_PRINT_COLORS` … `sectionLegendLabel`) followed by PR #98's block (`buildApprovedView`, `approvedTabLabel`, `approvalText`), unchanged.

- [ ] **Step 4: Resolve `src/lib/idCardQueue.test.js`.** In the import list, keep the union:

```js
  enrolledEntries, buildBatchView, sheetFillLabel, buildApprovedView, approvedTabLabel, approvalText,
  SECTION_PRINT_COLORS, sectionColorMap, sectionLegendLabel, SECTION_BORDER_OPACITY, sectionBorderColor,
```
For the describe blocks, keep master's (`sectionColorMap`, `sectionBorderColor`, `sectionLegendLabel`), then PR #98's (`buildApprovedView`, …). Check that every `describe(` is closed: master's `sectionLegendLabel` block must end with `  });\n});` before `describe('buildApprovedView'`.

- [ ] **Step 5: Resolve `src/pages/IDCardsPage.jsx`.** Take master's file and apply the live 2026-12-04 SIMS tree's additions (`.claude/worktrees/student-qr-activation-reprint-da859e/.superpowers/releases/qr-reprint-slip/sims/tree/sims/src/pages/IDCardsPage.jsx`). Keep master's `PassesPanel`, which uses `useStaffCollectionResource`. The whole resolved file:

```jsx
import { useState } from 'react';
import { collection, query } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useCollectionResource, useSchoolYearEnrollments, useSharedQueryResource, useStaffCollectionResource } from '../hooks/useCollection.js';
import { ResourceState } from '../components/ui.jsx';
import { isAdmin } from '../lib/access.js';
import { canManagePasses } from '../../shared/tempPass.js';
import { approvedTabLabel } from '../lib/idCardQueue.js';
import { S } from '../styles.js';
import BySectionTab from './idCards/BySectionTab.jsx';
import SavedBatchTab from './idCards/SavedBatchTab.jsx';
import RecentlyApprovedTab from './idCards/RecentlyApprovedTab.jsx';
import TempPassesTab from './idCards/TempPassesTab.jsx';
import QrRequestsTab from './idCards/QrRequestsTab.jsx';
import PassRequestsTab, { requestsTabLabel, usePassRequestList } from './idCards/PassRequestsTab.jsx';

export { requestsTabLabel };

// 'queue' is kept as the key so a remembered tab still opens the batch.
const ADMIN_TABS = [['section', 'By section'], ['queue', 'Saved batch'], ['qr', 'QR requests'], ['approved', 'Recently approved'], ['requests', 'Requests'], ['temp', 'Temporary passes']];
// Grade level coordinators and logistic operators handle temporary passes only.
const PASS_TABS = [['requests', 'Requests'], ['temp', 'Temporary passes']];
const PASS_TAB_KEYS = ['requests', 'temp'];
const STORAGE = 'sims.idCards.tab';
const readTab = (tabs) => {
  if (!tabs.length) return '';
  try { const v = localStorage.getItem(STORAGE); return tabs.some(([k]) => k === v) ? v : tabs[0][0]; }
  catch { return tabs[0][0]; }
};

// Official cards: administrators only, from the whole-school collections.
function OfficialCardsPanel({ tab, me, schoolYear, approvedResource }) {
  const sectionsResource = useCollectionResource('sections');
  const enrollmentsResource = useSchoolYearEnrollments(schoolYear);
  const studentsResource = useCollectionResource('students');
  const batchResource = useCollectionResource('id_card_batch');
  const resources = [sectionsResource, enrollmentsResource, studentsResource];
  if (resources.some(r => r.loading || r.error)) return <ResourceState resources={resources}/>;
  const data = { me, schoolYear, sections: sectionsResource.data, enrollments: enrollmentsResource.data, students: studentsResource.data };
  return tab === 'section' ? <BySectionTab {...data} />
    : tab === 'queue' ? <ResourceState resources={[batchResource]}><SavedBatchTab {...data} batchDocs={batchResource.data} /></ResourceState>
    : <ResourceState resources={[approvedResource]}><RecentlyApprovedTab {...data} approvedDocs={approvedResource.data} /></ResourceState>;
}
```
Then copy master's `PassesPanel` unchanged. Copy master's `IDCardsPage` with three changes:

```jsx
export default function IDCardsPage({ me, schoolYear }) {
  const admin = isAdmin(me);
  const printer = canManagePasses(me);
  const tabs = admin ? ADMIN_TABS : printer ? PASS_TABS : [];
  // The count on the tab label. Only administrators may read this collection.
  const approvedResource = useSharedQueryResource(admin ? 'id_card_approved|all' : 'id_card_approved|none',
    () => (admin ? query(collection(db, 'id_card_approved')) : null));
  // … master's chosen/tab/pending/setTab lines unchanged …
  const labelOf = (k, label) => (k === 'requests' ? requestsTabLabel(pending.requests.length, pending.truncated)
    : k === 'approved' ? approvedTabLabel(approvedResource.data.length) : label);
  // … master's JSX unchanged except the panel line:
  //       : <OfficialCardsPanel tab={tab} me={me} schoolYear={schoolYear} approvedResource={approvedResource} />}
```

- [ ] **Step 6: Check that no markers are left, and that the print paths delete the approved entry**

Run: `git diff --check; grep -rn "^<<<<<<<\|^>>>>>>>" firestore.rules src/ || echo clean`
Expected: `clean`.
Run: `grep -n "APPROVED" src/data/idCards.js`
Expected: `markIdCardsPrinted` and `markBatchPrinted` each have `batch.delete(doc(db, APPROVED, …))`.

- [ ] **Step 7: Run the affected tests**

Run: `npx vitest run src/lib/idCardQueue.test.js src/data/idCards.test.js src/pages/idCards`
Expected: PASS.
Run: `npx firebase emulators:exec --only firestore "npx vitest run -c vitest.rules.config.js tests/rules/idCardApproved.test.js tests/rules/qrReprints.test.js"`
Expected: PASS.
Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/approvedCardBackfill.test.js test/emulator/learnerRequests.test.js --no-file-parallelism"`
Expected: PASS.

- [ ] **Step 8: Commit the merge**

```bash
git add -A
git commit -m "Merge PR #98 (ID Cards Recently approved) into the QR queue branch

Resolves conflicts with master's pass, QR request and section-color work,
matching the live 2026-12-04 SIMS tree.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Shared blocker gains `queued`

**Files:**
- Modify: `shared/qrReprints.js:14-21`
- Test: `shared/qrReprints.test.js`

**Interfaces:**
- Produces: `qrReprintBlocker({ student, enrollment, sectionId, schoolYear, openRequest, queued = false })`. It returns
  `'not-in-class' | 'inactive' | 'no-lrn' | 'already-requested' | 'queued' | null`, with `already-requested` checked before `queued`.

- [ ] **Step 1: Write the failing test.** Add inside `describe('qrReprintBlocker', …)`:

```js
  it('refuses a learner whose card is queued in SIMS, unless a real request already explains it', () => {
    expect(blocker({ queued: true })).toBe('queued');
    expect(blocker({ queued: true, openRequest: true })).toBe('already-requested');
    expect(blocker({ queued: true, student: { ...printed, lrn: '' } })).toBe('no-lrn');
  });
```

- [ ] **Step 2: Run it and check it fails**

Run: `npx vitest run shared/qrReprints.test.js`
Expected: FAIL. `blocker({ queued: true })` is `null`.

- [ ] **Step 3: Implement**

```js
// The reason a learner cannot be requested, or null. A SIMS print record is not required: cards printed
// before SIMS recorded prints, or outside it, can be reprinted too (changed 2026-12-04 at the user's request).
// `queued`: the learner is in Recently approved or the Saved batch, so a card is already on its way (spec 2026-12-05).
export function qrReprintBlocker({ student, enrollment, sectionId, schoolYear, openRequest, queued = false }) {
  if (!student || !enrollment || enrollment.status !== 'enrolled' || enrollment.sectionId !== sectionId
      || enrollment.schoolYear !== schoolYear) return 'not-in-class';
  if ((student.status ?? 'active') !== 'active') return 'inactive';
  if (!String(student.lrn ?? '').trim()) return 'no-lrn';
  if (openRequest) return 'already-requested';
  if (queued) return 'queued';
  return null;
}
```

- [ ] **Step 4: Run it and check it passes**

Run: `npx vitest run shared/qrReprints.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/qrReprints.js shared/qrReprints.test.js
git commit -m "QR reprints: a learner queued in SIMS cannot be requested

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Print notices — trigger handler, triggers, rules

**Files:**
- Create: `functions/src/handlers/qrPrintNotices.js`
- Modify: `functions/index.js` (import line 2; triggers after `onStudentWritten`, about line 189)
- Modify: `firestore.rules` (after `match /qr_reprint_locks/{id}`)
- Test: `functions/test/emulator/qrPrintNotices.test.js` (new), `tests/rules/qrReprints.test.js`

**Interfaces:**
- Consumes: `inboxRef(db, uid, key)` from `./schoolAccess.js`; `qrReadyNotice({ name, place })` from `../../shared/qrReprints.js`; `fullName(student)` from `../lib/format.js`.
- Produces:
  - `notePrintedFromQueue(db, studentId, entry) → Promise<boolean>`: `true` when a notice was written;
  - `PRINT_NOTICES = 'qr_print_notices'`;
  - the document `qr_print_notices/{studentId}_{printedAtMillis}`, holding `{ studentId, sectionId, schoolYear, adviserUid, displayName, lrn, printedAt, printedBy, createdAt }`;
  - the inbox item `inboxRef(db, adviserUid, 'qrPrinted:<studentId>_<printedAtMillis>')`, holding `{ type: 'qr_card_printed', studentId, title, body, createdAt }`;
  - the exports `onIdCardBatchDeleted` and `onIdCardApprovedDeleted` from `functions/index.js`.

- [ ] **Step 1: Write the failing emulator test** `functions/test/emulator/qrPrintNotices.test.js`

```js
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
```

- [ ] **Step 2: Run it and check it fails**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/qrPrintNotices.test.js"`
Expected: FAIL. It cannot resolve `../../src/handlers/qrPrintNotices.js`.

- [ ] **Step 3: Create `functions/src/handlers/qrPrintNotices.js`**

```js
// "QR Code printing is done" for learners whose card was queued in SIMS (spec 2026-12-05). SIMS marks a
// card printed and deletes its id_card_batch / id_card_approved entries in one write, so the print is
// noticed from those deletes (onIdCardBatchDeleted, onIdCardApprovedDeleted in index.js).
// qr_print_notices is closed to clients; only this file writes it.
import { FieldValue } from 'firebase-admin/firestore';
import { inboxRef } from './schoolAccess.js';
import { qrReadyNotice } from '../../shared/qrReprints.js';
import { fullName } from '../lib/format.js';

export const PRINT_NOTICES = 'qr_print_notices';
const millis = (value) => (value?.toMillis ? value.toMillis() : null);

// `entry` is the deleted queue document's data. Returns true when a notice was written. Missing data
// (no print, old LRN, not enrolled, no adviser account) writes nothing; Firestore errors throw so the
// trigger retries, and the notice id (learner + print time) keeps a retry or a second queue from
// writing twice.
export async function notePrintedFromQueue(db, studentId, entry) {
  // A batch entry from a real QR reprint request: closePrintedQrReprints already closes and notifies it.
  if (!entry || (entry.requestId && entry.addedAt)) return false;
  const queuedAt = millis(entry.addedAt) ?? millis(entry.approvedAt);
  if (queuedAt === null) return false;
  const [studentSnap, settingsSnap] = await Promise.all([db.doc(`students/${studentId}`).get(), db.doc('settings/app').get()]);
  const student = studentSnap.data();
  const printedAt = millis(student?.idCard?.printedAt);
  // Not printed, printed for an old LRN, or printed before it was queued: the entry was removed,
  // dismissed or moved to the Saved batch, not printed.
  if (printedAt === null || !student.lrn || student.idCard.lrn !== student.lrn || printedAt < queuedAt) return false;
  const settings = settingsSnap.data() || {};
  const schoolYear = settings.currentSchoolYear;
  if (!schoolYear) return false;
  const enrollment = (await db.doc(`enrollments/${studentId}_${schoolYear}`).get()).data();
  if (enrollment?.status !== 'enrolled' || !enrollment.sectionId) return false;
  const adviserUid = (await db.doc(`sections/${enrollment.sectionId}`).get()).data()?.schoolAdviserUid;
  if (!adviserUid) return false;

  const key = `${studentId}_${printedAt}`;
  const ref = db.doc(`${PRINT_NOTICES}/${key}`);
  const name = fullName(student);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    // Reads end here.
    const at = FieldValue.serverTimestamp();
    tx.set(ref, { studentId, sectionId: enrollment.sectionId, schoolYear, adviserUid, displayName: name, lrn: student.lrn,
      printedAt: student.idCard.printedAt, printedBy: student.idCard.printedBy || '', createdAt: at });
    tx.set(inboxRef(db, adviserUid, `qrPrinted:${key}`),
      { type: 'qr_card_printed', studentId, ...qrReadyNotice({ name, place: settings.passPickupPlace }), createdAt: at });
    tx.set(db.collection('audit_log').doc(), { action: 'qrPrint.noticed', actorType: 'system', actorUid: 'system',
      targetType: 'qr_print_notice', targetId: key, details: { studentId, sectionId: enrollment.sectionId }, at });
    return true;
  });
}
```

`id_card_approved` entries carry a `requestId` too: the learner request id from PR #98. Only batch
entries (which have `addedAt`) count as reprint entries, hence `entry.requestId && entry.addedAt`.

- [ ] **Step 4: Wire the triggers in `functions/index.js`.** Change line 2:

```js
import { onDocumentCreated, onDocumentDeleted, onDocumentWritten, onDocumentWrittenWithAuthContext } from 'firebase-functions/v2/firestore';
```
Add the import next to the `qrReprints.js` import (line 35):

```js
import { notePrintedFromQueue } from './src/handlers/qrPrintNotices.js';
```
Add right after the `onStudentWritten` export:

```js
// A card printed from the Saved batch or Recently approved leaves its queue; the deletes tell the class
// adviser "QR Code printing is done" (spec 2026-12-05).
export const onIdCardBatchDeleted = onDocumentDeleted({ document: 'id_card_batch/{studentId}', retry: true },
  (event) => notePrintedFromQueue(db, event.params.studentId, event.data?.data()));
export const onIdCardApprovedDeleted = onDocumentDeleted({ document: 'id_card_approved/{studentId}', retry: true },
  (event) => notePrintedFromQueue(db, event.params.studentId, event.data?.data()));
```

- [ ] **Step 5: Run the emulator test and check it passes**

Run: the Step 2 command.
Expected: PASS (8 tests).

- [ ] **Step 6: Rules: write the failing test.** In `tests/rules/qrReprints.test.js`, add this to the `seed` callback:

```js
    await db.doc('qr_print_notices/S1_5000').set({ studentId: 'S1', adviserUid: 'gA', sectionId: 'SEC1', schoolYear: '2026-2027' });
```
Add these to the `it('no get, list, create, update or delete', …)` body:

```js
      await denied(db.doc('qr_print_notices/S1_5000').get());
      await denied(db.collection('qr_print_notices').get());
      await denied(db.doc('qr_print_notices/S1_6000').set({ studentId: 'S1' }));
      await denied(db.doc('qr_print_notices/S1_5000').delete());
```

Run: `npx firebase emulators:exec --only firestore "npx vitest run -c vitest.rules.config.js tests/rules/qrReprints.test.js"`
Expected: PASS already, because the rules' default deny covers it. Keep the test anyway: it pins the behaviour if a wildcard rule is ever added.

- [ ] **Step 7: Make the rule explicit.** In `firestore.rules`, after `match /qr_reprint_locks/{id} { allow read, write: if false; }`:

```
    match /qr_print_notices/{id} { allow read, write: if false; }
```
Run the Step 6 command again. Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add functions/src/handlers/qrPrintNotices.js functions/index.js functions/test/emulator/qrPrintNotices.test.js firestore.rules tests/rules/qrReprints.test.js
git commit -m "QR print notices: tell the class adviser when a queued card prints

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Adviser callables read the queue and the notices

**Files:**
- Modify: `functions/src/handlers/qrReprints.js` (add `approvedRef`; `requestQrReprints` transaction reads, about lines 100-106; replace `getQrReprintRequests`, lines 140-174)
- Test: `functions/test/emulator/qrReprints.test.js`

**Interfaces:**
- Consumes: `qrReprintBlocker({ …, queued })` (Task 2); `PRINT_NOTICES` (Task 3).
- Produces: `getQrReprintRequestsFn` returns `{ learners: [{ studentId, displayName, blocker }], requests: Row[] }`, where a `Row` is
  `{ id, kind: 'request'|'queued'|'done', studentId, displayName, reason, note, status, declineReason, createdAt, decidedAt }`.
  `status` is one of `pending|approved|printed|declined|withdrawn` for requests, `'queued'` for queued rows and `'done'` for done rows.
  For a done row, `createdAt` and `decidedAt` are the print time in ms. For a queued row, `createdAt` is when the learner was queued.

- [ ] **Step 1: Write the failing tests.** Add to `functions/test/emulator/qrReprints.test.js`, inside `describe('getQrReprintRequests', …)`:

```js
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
```
Inside `describe('requestQrReprints', …)`:

```js
  it('skips learners queued in the Saved batch or Recently approved', async () => {
    await db().doc('id_card_batch/S3').set({ addedAt: Timestamp.fromMillis(2000), addedBy: 'admin@x.test' });
    await db().doc('id_card_approved/S4').set({ approvedAt: Timestamp.fromMillis(3000), requestId: 'lr1', schoolYear: year });
    const { created, skipped } = await ask([item('S1'), item('S3'), item('S4')]);
    expect(created.map((c) => c.studentId)).toEqual(['S1']);
    expect(skipped).toEqual([{ studentId: 'S3', reason: 'queued' }, { studentId: 'S4', reason: 'queued' }]);
  });
```
The existing test `lists the class with blockers and the adviser's requests, newest first` uses
`expect.objectContaining`, so the new `kind` field keeps it passing.

- [ ] **Step 2: Run them and check they fail**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/qrReprints.test.js"`
Expected: 3 new FAILs. The blockers are `null`, there are no queued or done rows, and S3/S4 are created.

- [ ] **Step 3: Implement.** In `functions/src/handlers/qrReprints.js`, add this after `batchRef` (line 23):

```js
const approvedRef = (db, studentId) => db.doc(`id_card_approved/${studentId}`);
```
Add this import:

```js
import { PRINT_NOTICES } from './qrPrintNotices.js';
```
In `requestQrReprints`, replace the transaction's `Promise.all` and blocker lines (about lines 100-106):

```js
      const [student, enrollment, waiting, mine, batched, approved] = await Promise.all([
        tx.get(db.doc(`students/${studentId}`)), tx.get(db.doc(`enrollments/${studentId}_${schoolYear}`)),
        learnerOpen(db, studentId, schoolYear).get(), adviserOpen(db, uid, schoolYear).get(),
        tx.get(batchRef(db, studentId)), tx.get(approvedRef(db, studentId)),
      ]);
      if (now.schoolYear !== schoolYear) fail('failed-precondition', 'The school year changed. Try again.');
      requireAdviser(now, section.id);
      const blocker = qrReprintBlocker({ student: student.data(), enrollment: enrollment.data(), sectionId: section.id, schoolYear,
        openRequest: !waiting.empty, queued: batched.exists || approved.exists });
```
Replace the whole `getQrReprintRequests` function:

```js
const newestFirst = (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0);

export async function getQrReprintRequests(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.sectionId)) fail('invalid-argument', 'Choose a class.');
  const actor = await loadSchoolActor(deps);
  requireAdviser(actor, input.sectionId);
  const { schoolYear } = actor;
  const [enrolled, mine, printedNotices] = await Promise.all([
    db.collection('enrollments').where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).where('status', '==', 'enrolled').get(),
    requestsOf(db).where('requestedByUid', '==', uid).where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).get(),
    // Equality filters only: no composite index.
    db.collection(PRINT_NOTICES).where('adviserUid', '==', uid).where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).get(),
  ]);
  const rows = enrolled.docs.map((d) => d.data()).filter((e) => identifier(e.studentId));
  const ids = rows.map((e) => e.studentId);
  const [students, open, batched, approved] = await Promise.all([
    readAll(db, ids.map((id) => db.doc(`students/${id}`))),
    Promise.all(ids.map((id) => learnerOpen(db, id, schoolYear).get())),
    readAll(db, ids.map((id) => batchRef(db, id))),
    readAll(db, ids.map((id) => approvedRef(db, id))),
  ]);
  const inClass = rows.map((enrollment, i) => ({ studentId: ids[i], student: students[i], enrollment, openRequest: !open[i].empty,
    queue: batched[i] || approved[i] || null }))
    .filter((l) => l.student)
    .sort((a, b) => byName(a.student, b.student));
  const learners = inClass.map(({ studentId, student, enrollment, openRequest, queue }) => ({
    studentId, displayName: fullName(student),
    blocker: qrReprintBlocker({ student, enrollment, sectionId: input.sectionId, schoolYear, openRequest, queued: Boolean(queue) }),
  }));

  const blank = { reason: '', note: '', declineReason: '' };
  const requestRows = mine.docs.map((d) => {
    const r = d.data();
    return { id: d.id, kind: 'request', studentId: r.studentId || '', displayName: r.displayName || '', reason: r.reason || '', note: r.note || '',
      status: r.status, declineReason: r.status === 'declined' ? r.declineReason || '' : '', createdAt: millis(r.createdAt), decidedAt: millis(r.decidedAt),
      open: r.open === true };
  });
  // A card queued in SIMS shows as waiting, unless a real open request already stands for it (spec 2026-12-05).
  const queuedRows = inClass.filter((l) => l.queue && !l.openRequest).map(({ studentId, student, queue }) => ({
    id: `queued_${studentId}`, kind: 'queued', studentId, displayName: fullName(student), ...blank, status: 'queued',
    createdAt: millis(queue.addedAt) ?? millis(queue.approvedAt), decidedAt: null }));
  const doneRows = printedNotices.docs.map((d) => {
    const n = d.data();
    const at = millis(n.printedAt);
    return { id: d.id, kind: 'done', studentId: n.studentId || '', displayName: n.displayName || '', ...blank, status: 'done', createdAt: at, decidedAt: at };
  });
  // Open requests and queued rows always show, so they can be followed (and withdrawn while pending); the
  // newest closed requests and done rows fill the list up to ADVISER_LIST rows.
  const always = [...requestRows.filter((r) => r.open), ...queuedRows];
  const history = [...requestRows.filter((r) => !r.open), ...doneRows].sort(newestFirst).slice(0, Math.max(0, ADVISER_LIST - always.length));
  const requests = [...always, ...history].sort(newestFirst).map(({ open: _open, ...row }) => row);
  return { learners, requests };
}
```

- [ ] **Step 4: Run them and check they pass**

Run: the Step 2 command.
Expected: PASS (the existing tests and the 3 new ones).

- [ ] **Step 5: Commit**

```bash
git add functions/src/handlers/qrReprints.js functions/test/emulator/qrReprints.test.js
git commit -m "QR reprints: block queued learners and list waiting and done cards

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Parent App rows and labels

**Files:**
- Modify: `parent/src/strings.js` (after `qrBlockedRequested`, about line 483)
- Modify: `parent/src/lib/qrReprints.js`, `parent/src/lib/school.js:35`
- Modify: `parent/src/screens/school/QrReprintSheet.jsx` (`QrReprintHistory`)
- Test: `parent/src/lib/qrReprints.test.js`, `parent/src/lib/school.test.js`, `parent/src/screens/school/QrReprintSheet.test.js`

**Interfaces:**
- Consumes: the `Row` shape from Task 4.
- Produces: `qrRowDetail(row) → string` in `parent/src/lib/qrReprints.js`; `QR_STATUS_LABEL.queued`, `.done`, and `.printed` (now `S.qrRequestDone`).

- [ ] **Step 1: Write the failing tests.** In `parent/src/lib/qrReprints.test.js`, change the import to
`import { qrItems, qrUnchosen, pruneQrPicks, qrBlockerText, qrRowDetail, QR_STATUS_LABEL } from './qrReprints.js';` and add:

```js
it('labels queued and printed cards', () => {
  expect(qrBlockerText('queued')).toBe('QR Code on its way');
  expect(QR_STATUS_LABEL.queued).toBe('Waiting for print');
  expect(QR_STATUS_LABEL.done).toBe('QR Code printing is done');
  expect(QR_STATUS_LABEL.printed).toBe('QR Code printing is done');
});

describe('qrRowDetail', () => {
  it('explains a queued row, dates a done row, and gives reason and note for a request', () => {
    expect(qrRowDetail({ kind: 'queued' })).toBe('Added by the ID office — no need to request.');
    expect(qrRowDetail({ kind: 'done', decidedAt: Date.parse('2026-12-07T09:00:00+08:00') })).toBe('Printed Mon 7 Dec');
    expect(qrRowDetail({ kind: 'request', reason: 'lost', note: 'On the bus' })).toBe(`${S.passRequestLost} · On the bus`);
  });
});
```
In `parent/src/lib/school.test.js`, next to the `qr_reprint_request` expectation (line 32), add:

```js
    expect(inboxDestination({ type: 'qr_card_printed', studentId: 'S1' })).toBe('/school');
```
In `parent/src/screens/school/QrReprintSheet.test.js`, add inside `describe('QrReprintHistory', …)`:

```js
  it('shows queued and done rows without Withdraw', () => {
    const html = renderToStaticMarkup(createElement(QrReprintHistory, { busy: false, onWithdraw() {}, requests: [
      { id: 'queued_S3', kind: 'queued', studentId: 'S3', displayName: 'DIZON, DAN', reason: '', note: '', status: 'queued', declineReason: '', createdAt: 1, decidedAt: null },
      { id: 'S4_7000', kind: 'done', studentId: 'S4', displayName: 'ELLA, EVE', reason: '', note: '', status: 'done', declineReason: '', createdAt: 7000, decidedAt: 7000 },
    ] }));
    expect(html).toContain('Waiting for print');
    expect(html).toContain('Added by the ID office — no need to request.');
    expect(html).toContain('QR Code printing is done');
    expect(html).not.toContain(S.passRequestWithdraw);
  });
```

- [ ] **Step 2: Run them and check they fail**

Run: `npm --prefix parent test -- src/lib/qrReprints.test.js src/lib/school.test.js src/screens/school/QrReprintSheet.test.js`
Expected: FAIL. `qrRowDetail` is not exported, the labels are undefined, and the destination is the guardian path.

- [ ] **Step 3: Add the strings** in `parent/src/strings.js`, after `qrBlockedRequested`:

```js
  qrBlockedQueued: 'QR Code on its way',
  qrRequestQueued: 'Waiting for print',
  qrRequestQueuedNote: 'Added by the ID office — no need to request.',
  qrRequestDone: 'QR Code printing is done',
  qrRequestPrintedOn: 'Printed {date}',
```

- [ ] **Step 4: Update `parent/src/lib/qrReprints.js`**

```js
import S from '../strings.js';
import { MAX_OPEN_QR_REPRINTS, QR_REPRINT_REASONS } from '../../../shared/qrReprints.js';
import { formatDateLabel, manilaDate } from '../../../shared/dates.js';

const BLOCKERS = new Map([
  ['not-printed', S.qrBlockedNotPrinted], ['already-requested', S.qrBlockedRequested], ['no-lrn', S.passBlockedNoLrn],
  ['inactive', S.passBlockedInactive], ['not-in-class', S.passBlockedNotInClass], ['queued', S.qrBlockedQueued],
]);
export const qrBlockerText = (blocker) => (blocker ? BLOCKERS.get(blocker) || S.passBlockedOther : '');
export const QR_STATUS_LABEL = {
  pending: S.passRequestWaiting, approved: S.qrRequestApproved, printed: S.qrRequestDone, declined: S.passRequestDeclined,
  withdrawn: S.passRequestWithdrawn, queued: S.qrRequestQueued, done: S.qrRequestDone,
};
export const QR_REASON_LABEL = { lost: S.passRequestLost, damaged: S.passRequestDamaged };

// The line under a Sent requests row: why a queued card needs no request, when a queued card printed,
// or a real request's reason and note.
export function qrRowDetail(row) {
  if (row.kind === 'queued') return S.qrRequestQueuedNote;
  if (row.kind === 'done') return row.decidedAt ? S.qrRequestPrintedOn.replace('{date}', formatDateLabel(manilaDate(new Date(row.decidedAt)))) : '';
  return [QR_REASON_LABEL[row.reason], row.note].filter(Boolean).join(' · ');
}
```
Keep `qrItems`, `qrUnchosen` and `pruneQrPicks` below it, unchanged.

- [ ] **Step 5: Route the inbox item.** In `parent/src/lib/school.js` line 35:

```js
  if (item.type === 'learner_request' || item.type === 'temp_pass_request' || item.type === 'qr_reprint_request' || item.type === 'qr_card_printed') return '/school';
```

- [ ] **Step 6: Use `qrRowDetail` in `QrReprintHistory`.** In `QrReprintSheet.jsx`, change the import to add `qrRowDetail`:

```js
import { QR_REASON_LABEL, QR_STATUS_LABEL, pruneQrPicks, qrBlockerText, qrItems, qrRowDetail, qrUnchosen } from '../../lib/qrReprints.js';
```
Replace the detail line:

```jsx
          <div className="request-row-detail">{qrRowDetail(request)}</div>
```
Withdraw stays limited to `request.status === 'pending'`, so queued and done rows never show it.

- [ ] **Step 7: Run them and check they pass**

Run: the Step 2 command, then `npm --prefix parent test`.
Expected: PASS, including the existing sheet and strings tests. If `strings.test.js` checks key lists or the size of the strings, update it to include the new keys.

- [ ] **Step 8: Commit**

```bash
git add parent/src/strings.js parent/src/lib/qrReprints.js parent/src/lib/qrReprints.test.js parent/src/lib/school.js parent/src/lib/school.test.js parent/src/screens/school/QrReprintSheet.jsx parent/src/screens/school/QrReprintSheet.test.js
git commit -m "Parent App: QR Code on its way, Waiting for print and printing done rows

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: SIMS Mark as printed tells the Admin about adviser notices

**Files:**
- Modify: `src/lib/idCardQueue.js` (append)
- Modify: `src/components/IdCardPrintConfirm.jsx`
- Modify: `src/pages/idCards/SavedBatchTab.jsx:37,50`, `src/pages/idCards/RecentlyApprovedTab.jsx` (the `useIdCardPrintConfirm` call and the `ActionFeedback` line)
- Test: `src/lib/idCardQueue.test.js`

**Interfaces:**
- Produces:
  - `adviserNoticeSummary(students, { sections, enrollments, schoolYear }) → { advisers: number, without: number }`;
  - `adviserNoticeText({ advisers, without }) → string`;
  - `ADVISER_NOTICE_LINE`;
  - `useIdCardPrintConfirm(me, { onMarked, mark, adviserNotice })` returns `{ printAndConfirm, confirmDialog, notice }`, where `notice` is a React node or `null`.

- [ ] **Step 1: Write the failing test.** In `src/lib/idCardQueue.test.js`, add `adviserNoticeSummary, adviserNoticeText, ADVISER_NOTICE_LINE` to the import list and append:

```js
describe('adviser notices on print', () => {
  const sections = [{ id: 'A', schoolAdviserUid: 'u1' }, { id: 'B', schoolAdviserUid: 'u2' }, { id: 'C' }];
  const enrollments = [
    { studentId: 's1', sectionId: 'A', schoolYear: SY, status: 'enrolled' },
    { studentId: 's2', sectionId: 'A', schoolYear: SY, status: 'enrolled' },
    { studentId: 's3', sectionId: 'B', schoolYear: SY, status: 'enrolled' },
    { studentId: 's4', sectionId: 'C', schoolYear: SY, status: 'enrolled' },
    { studentId: 's5', sectionId: 'B', schoolYear: '2025-2026', status: 'enrolled' },
  ];
  const ids = (...list) => list.map((id) => ({ id }));
  it('counts distinct linked advisers and learners whose section has none', () => {
    expect(adviserNoticeSummary(ids('s1', 's2', 's3', 's4', 's5'), { sections, enrollments, schoolYear: SY })).toEqual({ advisers: 2, without: 2 });
  });
  it('words the summary', () => {
    expect(adviserNoticeText({ advisers: 2, without: 0 })).toBe('Printed. 2 advisers will be told.');
    expect(adviserNoticeText({ advisers: 1, without: 1 })).toBe('Printed. 1 adviser will be told. 1 learner has no adviser in the Parent App.');
    expect(adviserNoticeText({ advisers: 0, without: 3 })).toBe('Printed. 0 advisers will be told. 3 learners have no adviser in the Parent App.');
    expect(ADVISER_NOTICE_LINE).toBe('Their advisers will see QR Code printing is done in the Parent App.');
  });
});
```
`SY` is the school-year constant the test file already uses. If the file names it differently, use that name.

- [ ] **Step 2: Run it and check it fails**

Run: `npx vitest run src/lib/idCardQueue.test.js`
Expected: FAIL (not exported).

- [ ] **Step 3: Implement.** Append to `src/lib/idCardQueue.js`:

```js
// Printing from Recently approved or the Saved batch tells each learner's class adviser in the Parent App
// "QR Code printing is done" (spec 2026-12-05). The server sends it; this only tells the Admin who will hear.
export const ADVISER_NOTICE_LINE = 'Their advisers will see QR Code printing is done in the Parent App.';

export function adviserNoticeSummary(students, { sections, enrollments, schoolYear }) {
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const sectionOf = new Map(enrollments.filter((e) => e.schoolYear === schoolYear && e.status === 'enrolled').map((e) => [e.studentId, e.sectionId]));
  const advisers = new Set();
  let without = 0;
  for (const student of students) {
    const uid = sectionById.get(sectionOf.get(student.id))?.schoolAdviserUid;
    if (uid) advisers.add(uid); else without += 1;
  }
  return { advisers: advisers.size, without };
}

export function adviserNoticeText({ advisers, without }) {
  const told = `Printed. ${advisers} ${advisers === 1 ? 'adviser' : 'advisers'} will be told.`;
  return without ? `${told} ${without} ${without === 1 ? 'learner has' : 'learners have'} no adviser in the Parent App.` : told;
}
```

- [ ] **Step 4: Run it and check it passes**

Run: `npx vitest run src/lib/idCardQueue.test.js`
Expected: PASS.

- [ ] **Step 5: Update `src/components/IdCardPrintConfirm.jsx`**

```jsx
import { useState } from 'react';
import { Confirm } from './ui.jsx';
import { isAdmin } from '../lib/access.js';
import { ADVISER_NOTICE_LINE, adviserNoticeSummary, adviserNoticeText, cardsLabel } from '../lib/idCardQueue.js';
import { markIdCardsPrinted } from '../data/idCards.js';

// Browsers don't report whether the printer actually printed, so after the
// print dialog closes the person at the printer says whether the cards came
// out right. Only admins can write learner records, so only they are asked.
// `adviserNotice` ({ sections, enrollments, schoolYear }) is given by Recently approved and the Saved
// batch: their prints tell class advisers in the Parent App (spec 2026-12-05), and the box says so.
export function useIdCardPrintConfirm(me, { onMarked, mark = markIdCardsPrinted, adviserNotice = null } = {}) {
  const [batch, setBatch] = useState(null);
  const [notice, setNotice] = useState('');

  const printAndConfirm = (students) => {
    setNotice('');
    window.print();
    if (isAdmin(me) && students.length > 0) setBatch(students);
  };

  const question = batch && (batch.length === 1 ? 'Did this card print correctly?' : `Did these ${cardsLabel(batch.length)} print correctly?`);
  const confirmDialog = batch && (
    <Confirm
      title="Mark as printed?"
      danger={false}
      message={adviserNotice ? `${question} ${ADVISER_NOTICE_LINE}` : question}
      label="Yes, mark as printed"
      cancelLabel="No, don't mark"
      onYes={async () => {
        await mark(batch, me);
        if (adviserNotice) setNotice(adviserNoticeText(adviserNoticeSummary(batch, adviserNotice)));
        setBatch(null); onMarked?.();
      }}
      onNo={() => setBatch(null)}
    />
  );

  return { printAndConfirm, confirmDialog, notice: notice ? <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{notice}</p> : null };
}
```

- [ ] **Step 6: Pass `adviserNotice` from both tabs.** In `SavedBatchTab.jsx` line 37:

```jsx
  const { printAndConfirm, confirmDialog, notice } = useIdCardPrintConfirm(me, { mark: markBatchPrinted, adviserNotice: { sections, enrollments, schoolYear } });
```
Put `{notice}` on the line after `<ActionFeedback action={action} />` (line 50). Check that the component's props destructure `sections`, `enrollments` and `schoolYear`. If one is missing, add it: `IDCardsPage` already passes all three in `data`.

In `RecentlyApprovedTab.jsx`, make the same change:

```jsx
  const { printAndConfirm, confirmDialog, notice } = useIdCardPrintConfirm(me, { onMarked: clearSelection, adviserNotice: { sections, enrollments, schoolYear } });
```
Add `{notice}` after its `<ActionFeedback action={action} />`. Leave `BySectionTab` unchanged.

- [ ] **Step 7: Run the SIMS tests and the build**

Run: `npx vitest run src`
Expected: PASS.
Run: `npm run build`, with `VITE_*` loaded from the main checkout's `.env` into the process only. Never copy or print it.
Expected: build succeeds.

- [ ] **Step 8: Commit**

```bash
git add src/lib/idCardQueue.js src/lib/idCardQueue.test.js src/components/IdCardPrintConfirm.jsx src/pages/idCards/SavedBatchTab.jsx src/pages/idCards/RecentlyApprovedTab.jsx
git commit -m "SIMS: Mark as printed says advisers will see QR Code printing is done

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Full verification

- [ ] **Step 1: Unit suites**

Run: `npx vitest run`, `node scripts/syncShared.mjs; npm --prefix functions test`, `npm --prefix parent test`
Expected: all PASS.

- [ ] **Step 2: Rules suite**

Run: `npm run test:rules`
Expected: PASS.

- [ ] **Step 3: Functions emulator suite** (about 15 minutes; run it in the background)

Run: `npm run test:functions`
Expected: PASS.

- [ ] **Step 4: Builds**

Run: `npm run build` and `npm --prefix parent run build`, with env loaded per process from the main checkout.
Expected: both succeed, and the parent size check stays under its limit.

- [ ] **Step 5: Emulator browser check** (see the `emulator-browser-check` memory). Seed a section with `schoolAdviserUid`, two learners in `id_card_batch` / `id_card_approved`, and an adviser account. Then check:
  1. **Parent sheet:** "QR Code on its way" on both learners; Sent requests shows two "Waiting for print" rows.
  2. **SIMS Saved batch:** Print → the Mark as printed box shows the adviser line → Yes → "Printed. 1 adviser will be told."
  3. **Parent sheet again:** the row is now "QR Code printing is done", and the inbox has "QR card ready".

- [ ] **Step 6: Open the PR** against `master`. The body lists the merged PR #98, the new triggers and collection, and the release order. Close PR #98 once this PR merges.

---

## Release (separate, user-run; not part of this plan's tasks)

Order changed after the final review: Parent before the functions, because the old Parent bundle shows blank chips for `queued` and `done` rows.

1. **Rules:** download the live ruleset, add only `match /qr_print_notices/{id} { allow read, write: if false; }`, diff, and publish with a one-off config. `id_card_approved` is already live.
2. **Parent:** `npm run deploy:parent` with `PARENT_ENV_DIR`, `hosting:parent` only, byte-checked.
3. **Functions:** `getQrReprintRequestsFn`, `requestQrReprintsFn`, `onIdCardBatchDeleted`, `onIdCardApprovedDeleted`, right after Parent.
4. **SIMS:** deploy from the release tree (2026-12-04 live tree + `IdCardPrintConfirm.jsx`, `idCardQueue.js`, `SavedBatchTab.jsx`, `RecentlyApprovedTab.jsx`). Never deploy a root build. Grep the bundle for the reCAPTCHA key.
5. **Record:** write the deployment record under `docs/audits/deployments/2026-12-xx-qr-queued-print-notices/`.
