# QR reprint requests and adviser-made activation slips — Design

Date: 2026-12-04
Status: Approved in brainstorming 2026-12-04. Not implemented, not deployed.
Builds on: [2026-11-27-temp-pass-requests-design.md](2026-11-27-temp-pass-requests-design.md),
[2026-10-13-reissue-single-activation-slip-design.md](2026-10-13-reissue-single-activation-slip-design.md)
(`issueCodeFor` in `functions/src/handlers/codes.js`).

## Goal

Two independent Parent App features for class advisers (School mode, Class tab):

1. **QR reprint request.** The adviser asks the ID office to reprint a learner's official QR card
   (QR + name + LRN). An administrator approves it into the SIMS **Saved batch**, prints it with the
   existing layout, and the adviser is told it is ready.
2. **New activation slip.** The adviser taps a learner's name and makes a new parent activation slip
   on the spot, with no approval step. The learner's previous slip stops working at once.

The two parts share no data and can ship separately.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | What "QR" is reprinted | The official ID card QR print (QR encodes the LRN, with name and LRN), the same output as SIMS ID Cards today: same rules, same size, at most 80 per A4. Not the temporary pass. |
| 2 | Who prints QR reprints | The ID office in SIMS. Approved requests are added to the Saved batch (`id_card_batch`). |
| 3 | Who approves | Administrators (the only role that can use the Saved batch today; `id_card_batch` is `isAdmin()` in rules). |
| 4 | QR request eligibility | Enrolled in the adviser's section for the current, open school year; has an LRN; active; **official card already printed for the current LRN** (`isOfficialCardPrinted`). A learner not yet printed is already in the normal first-print queue. One open (pending or approved) request per learner. |
| 5 | QR request reason | Required: **Lost** or **Damaged**. Optional note, up to 500 characters. |
| 6 | QR request lifecycle | `pending` → `approved` → `printed`; or `declined` (reason required) from `pending`; or `withdrawn` by the adviser while `pending`. |
| 7 | QR adviser notice | Parent App inbox. Printed: "QR card for {name} is ready for pick-up at {place}." (uses `settings/app.passPickupPlace`; blank → "is ready for pick-up."). Declined: includes the reason. |
| 8 | Who makes activation slips | The class adviser, for learners in their own class. Not parents. **No approval**: the new slip is made and usable immediately; nobody in SIMS approves, reviews or releases it. |
| 9 | Slip output | The slip is shown on screen with **Save image** and **Print**. Same look and QR as the SIMS activation slip. |
| 10 | Effect on the old slip | Every open (issued/exhausted) code of the learner for that school year is revoked. Guardians already linked **stay linked** and keep counting toward the 2-guardian / 1-adviser slots. |
| 11 | Slip guard | Confirm dialog warning that the old slip stops working; reason required: Lost, Damaged, Not received, Other (Other needs text). Audit-logged and rate-limited. |

## Part 1 — QR reprint requests

### Parent App

- Class tab action **Request QR reprint** opens a sheet listing the class (same pattern as
  `PassRequestSheet`): each learner shows either a tick box with a Lost/Damaged choice, or why they
  cannot be picked ("Not printed yet", "Already requested", "No LRN", "Not active").
- Below the list: the adviser's requests with Waiting / Approved / Printed / Declined (with reason),
  and **Withdraw** on waiting ones.
- Nothing is sent while a ticked learner has no Lost/Damaged choice.
- At most 40 open requests per adviser (same cap as temp passes).

### SIMS

- New **QR requests** tab in ID Cards, visible to administrators.
- Waiting requests (oldest first) show learner, section, reason, note, requested by/at, with
  **Approve** and **Decline** (decline asks for a reason).
- **Approve** writes the request `approved` and adds the learner to `id_card_batch` in the same
  transaction (server-side, `addedBy` = approver). The request shows "In saved batch".
- If an approved learner is later removed from the batch without being printed, the request shows
  "Not in batch" with **Add to batch again** and **Decline**.
- Printing stays in the Saved batch tab, unchanged. A learner already marked printed is still
  printable from the batch (the batch does not filter printed learners).

### Closing a request on print

`markBatchPrinted` already writes `students/{id}.idCard.printedAt` and removes the batch entry. The
existing `onStudentWritten` trigger gains one step: when `idCard.printedAt` changes, any `approved`
request for that learner becomes `printed` (`decidedAt`, `printedBy` from `idCard.printedBy`) and the
adviser's inbox notice is written. This also closes the request when the card is printed from By
section instead of the batch.

### Data

`qr_reprint_requests/{id}`:
`{ studentId, sectionId, sectionName, gradeLevel, schoolYear, reason: 'lost'|'damaged', note,
status: 'pending'|'approved'|'printed'|'declined'|'withdrawn', open, displayName, lrn, requestedByUid,
requestedByName, requestedByEmail, createdAt, approvedBy, approvedAt, decidedBy, decidedAt, declineReason, printedBy }`.
Callables and triggers only; rules deny all client reads and writes.

Inbox item for the adviser: `{ type: 'qr_reprint_request', requestId, status, studentName, ... }`.

An `open` boolean (true while pending or approved) keeps the adviser and learner queries equality-only,
so they need no composite index. The SIMS list needs `(status, schoolYear, createdAt)` ascending and
descending. Filings are serialized by `qr_reprint_locks` documents, as temp-pass requests are.

### Callables

| Name | Caller | Purpose |
|---|---|---|
| `requestQrReprintsFn` | school (adviser of the section) | Create requests for ticked learners, `{ sectionId, items: [{ studentId, reason }], note }` → `{ created, skipped }` |
| `withdrawQrReprintFn` | school (requester) | Withdraw own pending request |
| `getQrReprintRequestsFn` | school (adviser) | Class list with blockers, plus own requests |
| `listQrReprintRequestsFn` | staff (admin) | Requests by status |
| `approveQrReprintFn` | staff (admin) | Approve and add to `id_card_batch`; also "add again" for an approved request not in the batch |
| `declineQrReprintFn` | staff (admin) | Decline pending or approved-not-printed, with reason; removes the batch entry if it was added by this request and not printed |

Each adviser filing is a transaction holding adviser and learner locks (same `lockRef` pattern as
`requestTempPasses`), re-checking eligibility and the one-open-request rule.

## Part 2 — Adviser-made activation slip

### Parent App

- In the Class tab, tapping a learner's name opens the learner sheet (today: history). It gains
  **New activation slip**.
- Confirm dialog: "The current slip for {name} will stop working. Parents already linked stay linked."
  Reason picker: Lost, Damaged, Not received, Other (Other requires text, up to 200 characters).
- On success, a slip view shows the new slip with **Save image** (PNG drawn on a canvas) and
  **Print** (browser print of a single slip on A4, same size as the SIMS slip). Closing the view
  warns that the code is not shown again; a new slip can be made, which revokes this one.
- Errors shown as plain text: all slots linked ("All guardian and adviser slots are linked. Ask the
  registrar to revoke a link first."), restricted learner, year ended, not in your class, rate limit.

### Server

`reissueClassActivationCodeFn` (school call), `{ studentId, reason }` → `{ slip, slotsFree }`:

1. Load the school actor; the learner must be enrolled for the current school year in a section
   the caller advises (same check as `requireAdviser`).
2. Year open, learner exists and is not `activationRestricted`.
3. Rate limit `adviserReissueCode` (per adviser).
4. Call the existing `issueCodeFor` (revokes open codes, issues a new code with slots pre-filled from
   active links). `skipped: 'fully-linked'` → `failed-precondition` with the message above.
5. Audit `code.reissued` with `actorType: 'adviser'`, `actorUid`, `details: { schoolYear, reason,
   sectionId, guardianSlotsFree, adviserSlotsFree }`.
6. Return the raw code once. It is never stored (only its hash, as today).

`issueCodeFor` is exported from `codes.js` (it is module-private today); no change to its behaviour.

### Shared slip layout

The slip text (`slipInstructions`), activation URL (`activationUrl`) and single-slip dimensions move
from `src/lib/slipLayout.js` to `shared/activationSlip.js` (re-exported from `slipLayout.js`), used by SIMS `ActivationSlipsPrintable` and the Parent App slip view,
so both print the same slip. SIMS output must not change (existing `slipLayout` and
`printedNames` tests keep passing).

## Error handling

- All callables use the existing `CallableError` codes and plain-language messages.
- Partial sends (QR requests) report per-learner skips with reasons, as temp-pass requests do.
- The print-closing trigger is idempotent: it only moves `approved` → `printed` and ignores other
  statuses, so retries do not send duplicate notices.

## Testing

- Unit: QR request blockers and pick handling (Parent `lib`), shared slip text/URL.
- Emulator: each QR callable (eligibility, one-open rule, cap, withdraw, approve → batch entry,
  decline, add again), the `onStudentWritten` print step, and `reissueClassActivationCodeFn`
  (own class only, restricted, fully linked, old code revoked, linked guardians untouched, audit).
- Rules: clients cannot read or write `qr_reprint_requests`; `id_card_batch` stays admin-only.
- Parent screen tests for the request sheet and the slip view.

## Release

Rules + indexes + functions first; then SIMS from the documented release tree (never a root
build; check the reCAPTCHA key in the bundle); then Parent with `npm run deploy:parent`
(`hosting:parent` only), byte-checked, recorded under `docs/audits/deployments/`.

## Out of scope

- Parents making their own slips.
- Any approval, request queue or SIMS review for adviser-made slips (they are only audit-logged).
- Unlinking guardians when a new slip is made.
- Non-admin approval of QR requests.
- Changing the official card layout.
