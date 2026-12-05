# QR Code on its way: queued learners in the adviser's QR requests — Design

Date: 2026-12-05
Status: Approved in brainstorming 2026-12-05. Not implemented, not deployed.
Builds on: [2026-12-04-qr-reprint-and-adviser-slip-design.md](2026-12-04-qr-reprint-and-adviser-slip-design.md)
(Part 1, QR reprint requests) and PR #98 (SIMS ID Cards › Recently approved, branch
`claude/student-approval-qr-printing-04f9fa`, live since 2026-10-30 but never merged).

## Problem

When an Admin or Curriculum adviser approves an Add Learner request from the Parent App, the server
creates `id_card_approved/{studentId}`. The learner then appears in SIMS ID Cards › Recently approved,
from where the ID office prints the card or moves it to the Saved batch (`id_card_batch`).

The adviser sees the new learner in their class and can still file a QR reprint request (Lost/Damaged)
for them in Parent App › Class › Request QR reprint. That request duplicates a card the ID office
already has queued.

## Goal

A learner whose QR card is already queued in SIMS cannot be requested again. Instead, the adviser sees
that card's progress in Sent requests without filing anything. When the card prints, the adviser is
told, and the Admin who prints is told that the advisers will be told.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | What counts as queued | The learner has an `id_card_approved` entry (Recently approved) **or** an `id_card_batch` entry (Saved batch), however it got there, including entries an Admin added by hand. |
| 2 | Class list | A queued learner cannot be ticked. The reason shown is **QR Code on its way**. |
| 3 | Sent requests while queued | An automatic row: status chip **Waiting for print**, the line "Added by the ID office — no need to request.", and no Withdraw button. It is worked out from the live queue each time the sheet opens, and nothing is stored for it. If the learner also has a real open QR request, only the real request row shows. |
| 4 | After printing | The row becomes **QR Code printing is done** and stays in the history. The adviser gets the existing inbox notice "QR card for {name} is ready for pick-up at {place}." (`qrReadyNotice`). After that, the learner can be requested again (Lost/Damaged). |
| 5 | Real reprint requests | A printed real request shows the same chip, **QR Code printing is done**, instead of "Printed". |
| 6 | Dismissed or removed without printing | The row disappears and no notice is sent. |
| 7 | Who is told | The adviser of the learner's current section at print time: `sections/{sectionId}.schoolAdviserUid` for the learner's current-year enrollment. If no adviser is linked, no record is written and nothing is sent. |
| 8 | Admin message box | In Recently approved and the Saved batch, the existing **Mark as printed?** box adds: "Their advisers will see QR Code printing is done in the Parent App." After Yes: "Printed. N advisers will be told." If some learners' sections have no linked adviser, it adds "M learners have no adviser in the Parent App." By section printing is unchanged. |
| 9 | PR #98 | Merged into this feature branch, with its 4 conflicts against master resolved (`firestore.rules`, `src/lib/idCardQueue.js`, `src/lib/idCardQueue.test.js`, `src/pages/IDCardsPage.jsx`). The merged result must match the live behaviour. PR #98 is closed once this lands. |

## Parent App

`QrReprintSheet` (Class › Request QR reprint):

- **The pick list:** learners blocked with `queued` show **QR Code on its way** and have no tick box.
- **Sent requests:** this list merges three row kinds, newest first:
  - real requests (unchanged, except that the printed chip becomes **QR Code printing is done**);
  - `queued` rows: **Waiting for print**, "Added by the ID office — no need to request.", no actions;
  - `done` rows from print notices: **QR Code printing is done**, with the print date.
- **Strings** go in `parent/src/strings.js`.

## Server

### Reading the queue (`functions/src/handlers/qrReprints.js`)

- **The blocker:** `qrReprintBlocker` (`shared/qrReprints.js`) gains `queued` as an input and returns
  `'queued'` after the `already-requested` check. A learner who already has a real open request keeps
  `already-requested`, because that request row is the one that shows.
- **`getQrReprintRequestsFn`:** this already reads every enrolled learner of the section. It also reads
  `id_card_batch/{id}` and `id_card_approved/{id}` for those learners (`getAll`, in chunks of 100) and
  computes `queued` per learner. It then returns:
  - `learners[].blocker`, which may be `'queued'`;
  - in `requests`, one synthetic row per queued learner without an open real request:
    `{ id: 'queued_<studentId>', kind: 'queued', studentId, displayName, status: 'queued', createdAt, ... }`
    (`createdAt` = the entry's `addedAt` or `approvedAt`; `decidedAt` is null);
  - in `requests`, `done` rows read from `qr_print_notices` where `adviserUid == uid`,
    `sectionId == sectionId` and `schoolYear == schoolYear` (equality filters only, so no composite
    index is needed): `{ id, kind: 'done', studentId, displayName, status: 'done', createdAt, decidedAt }`
    (both = the print time in ms). Every row, whatever its kind, has the same fields:
    `id, kind, studentId, displayName, reason, note, status, declineReason, createdAt, decidedAt`.

  Open real requests and queued rows always show. Closed real requests and done rows share the rest
  of the `ADVISER_LIST` (50) rows, newest first.
- **`requestQrReprintsFn`:** inside the existing per-learner transaction, it also reads both queue
  documents before the "Reads end here" line, so a learner queued at the same moment is skipped with
  reason `queued`.
- **`listQrReprintRequestsFn` (SIMS list):** unchanged. It does not show queue rows or print notices.

### Detecting a print (`functions/src/handlers/qrPrintNotices.js`, new)

SIMS marks a card printed and deletes the learner's `id_card_batch` and `id_card_approved` entries in
one write (`markBatchPrinted` / the PR #98 print path). By the time `onStudentWritten` runs, the queue
entries are already gone, so the print is detected from the deletes instead.

Two triggers, `onIdCardBatchDeleted` (`id_card_batch/{studentId}`) and `onIdCardApprovedDeleted`
(`id_card_approved/{studentId}`), both with `retry: true`, call `notePrintedFromQueue(db, studentId, entry)`:

1. **Reprint entries:** if `entry.requestId && entry.addedAt` is set, return. That batch entry came from
   a real QR reprint request, which `closePrintedQrReprints` already closes and notifies. A Recently
   approved entry also carries a `requestId` (the learner request's id) but has no `addedAt`, so it is
   not skipped.
2. **Print check:** read `students/{studentId}`. Continue only if `idCard.printedAt` is set,
   `idCard.lrn === lrn`, and `printedAt >= (entry.addedAt ?? entry.approvedAt)`. Otherwise the entry was
   dismissed, removed or moved (Recently approved → Saved batch also deletes the approved entry), and
   the function returns.
3. **Section and adviser:** read the current school year (`currentYear`),
   `enrollments/{studentId}_{schoolYear}` (must be `enrolled`) and `sections/{sectionId}`. If there is
   no `schoolAdviserUid`, return.
4. **Write once:** in a transaction, read `qr_print_notices/{studentId}_{printedAtMillis}`. If it
   exists, return. That covers a learner in both queues and a retried trigger. Otherwise write it
   `{ studentId, sectionId, schoolYear, adviserUid, displayName, lrn, printedAt, printedBy, createdAt }`,
   write the inbox item `inboxRef(db, adviserUid, 'qrPrinted:<studentId>_<printedAtMillis>')` with
   `{ type: 'qr_card_printed', studentId, ...qrReadyNotice({ name, place: settings/app.passPickupPlace }) }`,
   and write an audit row `qrPrint.noticed` (actor `system`).

The Recently approved → Saved batch move (`addApprovedToBatch`) deletes the approved entry, but the
learner's `printedAt` is older than `approvedAt` (or missing), so step 2 stops it.

### Rules

`match /qr_print_notices/{id} { allow read, write: if false; }`. Only the server reads and writes the
collection. The rules change starts from a fresh download of the live ruleset, adds only these lines,
and is published with a one-off config (see the 2026-10-30 and 2026-11-28 deployment records).

## SIMS

- **The message box:** `useIdCardPrintConfirm` gains an optional `adviserNotice` (on for Recently
  approved and Saved batch, off for By section). When it is on:
  - the Mark as printed message adds "Their advisers will see QR Code printing is done in the Parent App.";
  - after Yes, `ActionFeedback` shows "Printed. N advisers will be told.", where N is the count of
    distinct `schoolAdviserUid` among the printed learners' current sections (read from the sections
    SIMS already loads). When M > 0 it adds "M learners have no adviser in the Parent App."
- **Shared logic:** the count comes from a pure helper `adviserNoticeSummary(students, sections,
  enrollments, schoolYear)` in `src/lib/idCardQueue.js`.

## Error handling

- **Triggers:** they never throw for missing data (no student, no enrollment, no adviser). They return
  and write nothing. Firestore errors throw, so `retry: true` runs them again, and the write-once
  document stops a duplicate notice.
- **SIMS:** the message box text is informational. Marking printed works exactly as before even when
  the count cannot be worked out.

## Testing

- **Unit:**
  - `qrReprintBlocker` with `queued`;
  - the Parent row building and labels;
  - `adviserNoticeSummary`.
- **Emulator:**
  - `getQrReprintRequestsFn`: queued blocker, queued row, queued row hidden when a real request is
    open, done rows, the 50-row cap;
  - `requestQrReprintsFn`: skips queued learners;
  - triggers:
    - print from the batch writes one notice and inbox item;
    - print from Recently approved does the same;
    - a learner in both queues gets one notice;
    - dismiss, remove, and move-to-batch write nothing;
    - `requestId` entries are skipped;
    - no adviser writes nothing;
    - a retry writes nothing new.
- **Rules:** clients cannot read or write `qr_print_notices`; the PR #98 rules tests still pass.
- **Screens:** Parent tests for the three row kinds; SIMS tests for the message box line and summary.
- **Regression:** the existing QR reprint, PR #98 and ID card tests still pass.

## Release

Parent goes before the functions (changed 2026-12-05 after the final review). The old Parent bundle
does not know the `queued` and `done` statuses, so it would show blank chips against the new
`getQrReprintRequestsFn`; the new Parent bundle works against the old functions.

1. Rules (live ruleset + `qr_print_notices` line).
2. Parent with `npm run deploy:parent` (`hosting:parent` only), byte-checked.
3. The changed and new functions (`getQrReprintRequestsFn`, `requestQrReprintsFn`,
   `onIdCardBatchDeleted`, `onIdCardApprovedDeleted`), right after Parent.
4. SIMS from the documented release tree (never a root build). The PR #98 merge touches SIMS files, so
   diff the release tree against the live one, and check the bundle for the reCAPTCHA key.
5. Record each step under `docs/audits/deployments/`.

## Out of scope

- Notices for By section prints of learners who were never queued.
- Showing queue rows or print notices in the SIMS QR requests tab.
- Changing how Recently approved, the Saved batch or the official card print.
- Notices to parents.
