# Saved batch history: who added, who approved, and whether it printed — Design

Date: 2026-12-06
Status: Approved in brainstorming 2026-12-06. Not implemented, not deployed.
Builds on: [2026-10-06-id-card-saved-batch-design.md](2026-10-06-id-card-saved-batch-design.md),
[2026-12-04-qr-reprint-and-adviser-slip-design.md](2026-12-04-qr-reprint-and-adviser-slip-design.md) and
[2026-12-05-qr-queued-waiting-for-print-design.md](2026-12-05-qr-queued-waiting-for-print-design.md).

## Problem

SIMS ID Cards › Saved batch (`id_card_batch/{studentId}`) already stores `addedAt` and `addedBy` for each
learner, and `requestId` when an approved QR request put the learner there, but the tab shows none of it.
Learners reach the batch three ways: the **Add a learner** search, **Recently approved › Add to batch**
(approved Add Learner requests) and **QR requests › Approve**. Printing (`markBatchPrinted`), **Remove**
and **Clear batch** delete the entry, so once a learner leaves the batch nothing in the batch says who
handled them or whether their card printed. Only the learner record keeps the latest
`idCard.printedAt / printedBy`.

## Goal

An Admin can see, for every learner in the Saved batch, who added them, how, who approved the request
behind it and who asked for it. An Admin can also look back at every add, removal, clear and print, and
see at a glance whether a learner's card has printed.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Where | Both: a second line on each batch row, and a **History** view inside the Saved batch tab. |
| 2 | Who | Both people: **Added by** (who put the learner in the batch), plus **Approved by** and **Asked by** when a request is behind it. A search add shows Added by only. |
| 3 | Status | Full lifecycle: Waiting to print → Printed (by, when), or Removed / Cleared / Declined (by, when). A learner who already had a card for their current LRN when added is flagged **Reprint**. |
| 4 | History location | A **Batch · N \| History** switch at the top of the Saved batch tab. No new tab, and not under Guardians › Audit log. |
| 5 | Past data | Seed what exists: current batch entries become `added` events and each learner's latest print becomes a `printed` event. Older prints and past removals can't be recovered. |
| 6 | How it's written | Same-write log: a new append-only `id_card_batch_log` collection, written in the same Firestore batch or transaction as the change it records. |
| 7 | Scope | Saved batch only. Prints from By section and directly from Recently approved are not logged here; the learner record still keeps their latest print. |
| 8 | "Printed" badge | Renamed **Reprint** on batch rows and in Add a learner search results. It has always meant "a card was printed before", not "this one is done". |
| 9 | Retention | 2 years, the same as `audit_log`. |

## Data

### Batch entry `id_card_batch/{studentId}`

The existing `addedAt`, `addedBy` and `requestId` fields stay. Four fields are added on every new write:

| Field | Value |
|---|---|
| `addedByName` | The adding staff member's profile name (`users/{email}.name`), so rows read "Added by SIR GETHS" rather than an email. `''` when unknown. |
| `source` | `search` (Add a learner), `approved` (Recently approved), `qr` (QR request approved) |
| `approvedBy` | The approver's name or email when a request is behind the entry: `id_card_approved.approvedByName` for `approved`, and the approving Admin for `qr`. `''` for `search`. |
| `requestedBy` | The name of the person who asked: the learner request's or QR request's `requestedByName`. `''` for `search`. |

`approvedCardEntry` (`functions/src/lib/approvedCards.js`) gains `requestedByName`, taken from the learner
request when it is approved, so Recently approved can pass it on. Entries created before this release
have no `requestedByName`, and their batch rows simply leave Asked by out.

Entries written before this release have no `source`. Rows treat them as `qr` when `requestId` is set and
otherwise as **before history** (no "via" text).

### History entry `id_card_batch_log/{autoId}`

```
{ studentId, lrn, name, sectionId, sectionLabel, schoolYear,
  event,        // 'added' | 'removed' | 'cleared' | 'printed' | 'declined'
  actor,        // email of who did it (checked by the rules)
  actorName,    // their profile name, for display only ('' when unknown)
  at,           // server time
  source, approvedBy, requestedBy,   // copied from the batch entry ('' when absent)
  reprint,      // boolean: a card was printed for the current LRN before this add
  seeded }      // true only for entries made by the seed script
```

Name, LRN and section are copied into the entry when it is written. The history still reads correctly
after a learner changes section or is deleted.

### Events

| Event | Written by | In the same write as |
|---|---|---|
| `added` (search / approved) | SIMS client | `addApprovedToBatch` / `addToIdCardBatch` in `src/data/idCards.js` |
| `added` (qr) | `approveQrReprint`, `functions/src/handlers/qrReprints.js` | the transaction that creates the batch entry. Skipped when the entry already exists by hand (no `requestId`). |
| `removed` | SIMS client | `removeFromIdCardBatch`, which becomes a writeBatch (delete + log) |
| `cleared` | SIMS client | `clearIdCardBatch`, one log entry per learner |
| `printed` | SIMS client | `markBatchPrinted`, after **Yes, mark as printed** |
| `declined` | `declineQrReprint` | the transaction that deletes the batch entry, only when it does (`entry.requestId === id`) |

**No, don't mark** writes nothing, and the learner stays Waiting to print. Ops per learner in
`writeInChunks` go up by one (add 2→3, remove 1→2, clear 1→2, print 3→4).

The client functions take the learner's display data (`{ student, section }` from the batch view) as well
as the ids, so they can fill `name`, `lrn`, `sectionId`, `sectionLabel` and `reprint` without extra reads.
For a `notPrintable` entry whose learner record is missing, `name` and `lrn` are `''` and `sectionId` is `''`.

## UI

### Batch rows (`src/pages/idCards/SavedBatchTab.jsx`)

Each learner gets a second, muted line under the name and LRN:

> CAMISO, TREXY A. 126586170026 · **Waiting to print** · `Reprint`
> Added by Sir Geths · Dec 6, 9:14 AM · via QR request · approved by Sir Geths · asked by Ms. Reyes

- A search add reads "Added by … · via search". A before-history entry reads "Added by … · date".
- The `Reprint` badge shows when `isIdCardPrinted(student)` is true, the same test as today's "Printed" badge.
- The **Not enrolled — won't print** card gets the same second line.

### History view

A **Batch · N | History** segmented switch sits above the Add a learner card. History shows:

- **Learner**: the same name/LRN search as Add a learner, over all enrolled learners. Picking one filters to that learner's timeline. A clear (×) button returns to everyone.
- **Event**: All, Added, Printed, Removed, Cleared, Declined.
- **When**: Today, Last 7 days, Last 30 days, This school year (default).
- **List**, newest first, 50 per page, with **Load more**. Columns: When · Learner (name, LRN, section) ·
  event badge · By · Details (via source, approved by, asked by, `Reprint`, and *Recorded before history
  started* for seeded entries).
- When a single learner is picked and their latest event is `printed`, a summary line above the list reads
  **Printed by {actor} on {date}**. Otherwise it reads **In the batch — waiting to print** if they're in the
  batch now, or **Not printed from the batch** if they aren't.
- Empty state: "No batch history for these filters."

Queries (all `orderBy('at', 'desc')`, `limit(50)`, `startAfter` for Load more):

| Filter | Query | Index |
|---|---|---|
| Default / time range | `where('schoolYear','==',sy)`, `where('at','>=',from)` | `schoolYear ASC, at DESC` |
| + event | `+ where('event','==',e)` | `schoolYear ASC, event ASC, at DESC` |
| Learner | `where('studentId','==',id)` (all years) | `studentId ASC, at DESC` |
| Learner + event | `+ where('event','==',e)` | `studentId ASC, event ASC, at DESC` |

The data module for these queries lives in a new `src/data/idCardBatchLog.js`. Row text builders live
in `src/lib/idCardBatchLog.js`, so they can be tested without React.

## Rules (`firestore.rules`)

```
match /id_card_batch_log/{id} {
  allow read: if isAdmin();
  allow create: if isAdmin()
    && request.resource.data.actor == request.auth.token.email
    && request.resource.data.at == request.time
    && request.resource.data.event in ['added', 'removed', 'cleared', 'printed']
    && request.resource.data.seeded == false
    && request.resource.data.keys().hasOnly(['studentId', 'lrn', 'name', 'sectionId', 'sectionLabel',
         'schoolYear', 'event', 'actor', 'actorName', 'at', 'source', 'approvedBy', 'requestedBy', 'reprint', 'seeded'])
    && (request.resource.data.event != 'added' || request.resource.data.source in ['search', 'approved']);
  allow update, delete: if false;
}
```

`declined` and `added` with `source: 'qr'` come only from the server (Admin SDK). `id_card_batch` rules stay
`isAdmin()` read/write.

## Retention

`functions/src/handlers/scheduled.js` deletes `id_card_batch_log` entries with `at` older than
`cut.auditBeforeMs` (730 days), next to the existing `audit_log` cleanup, and counts them in its summary.

## Seeding past data

A one-time script, `functions/scripts/seedBatchLog.mjs`, follows the shape of `approvedCardBackfill.js`:
it does a dry run by default, takes `--apply` to write, and prints a count and skip reasons.

- For each `id_card_batch` entry, it writes `seed_added_{studentId}` with event `added`, actor `addedBy`,
  at `addedAt`, and source `qr` if `requestId` is set, otherwise `before`.
- For each student with `idCard.printedAt`, it writes `seed_printed_{studentId}` with event `printed`, actor
  `idCard.printedBy` and at `idCard.printedAt`.
- Name, LRN and section come from the learner's current record and current-year enrollment.
- Every entry has `seeded: true`. Fixed ids plus `create()` mean a second run adds nothing.

History labels seeded entries *Recorded before history started*. The `source` value `before` is used
only by the seed.

## Tests

- `src/data/idCards.test.js`: each add, remove, clear and print writes its log entry in the same batch,
  with the right fields, and chunking still respects 500 ops.
- `src/lib/idCardBatchLog.test.js`: row line text for each source, the Reprint flag, the learner summary
  line and the event labels.
- Rules tests: an Admin can create a valid entry. Refused: a wrong actor, a client time, a `declined` event,
  `seeded: true`, extra fields, any update or delete, and any read by a non-admin.
- Emulator tests (`functions/test/emulator/qrReprints.test.js`): approve writes `added`/`qr` with
  approvedBy and requestedBy, an approve over a hand-added entry writes no log, and decline writes
  `declined` only when it removes the entry.
- `functions` retention test: old `id_card_batch_log` entries are deleted.
- Seed script test against the emulator: dry run writes nothing, apply writes the expected ids, and a
  second apply adds nothing.
- Index test: `firestore.indexes.json` has the four indexes above.

## Release

SIMS and functions only. The Parent App is unchanged.

1. Firestore rules and indexes. Wait for the indexes to finish building.
2. The seed script: dry run, then `--apply`. It runs **before** the functions and SIMS go live: only the
   new code writes log entries, so nothing can be logged twice. A learner added or printed between this step
   and step 4 by the old SIMS is not logged.
3. Functions: `approveQrReprint`, `declineQrReprint`, learner request approval (for `requestedByName`)
   and the scheduled cleanup.
4. SIMS hosting, built from the release tree per the documented SIMS release preparation, with the
   reCAPTCHA key check on the bundle.
5. Record the deployment under `docs/audits/deployments/`.

Unsafe orders:
- SIMS hosting before the rules: every add, remove, clear and print commits its log entry in the same write,
  so the rules refuse the whole write and these actions fail for every administrator. Rolling the rules back
  while the new SIMS is live does the same.
- SIMS hosting before the indexes finish building: writes work, but the History view reports a missing index
  until the build ends.
- The seed after the functions or SIMS go live: learners added or printed in between get a second, seeded
  entry labelled *Recorded before history started*.

Safe: functions before the rules (the server bypasses rules); rules or functions ahead of SIMS (an older
SIMS keeps working and simply does not log).

## Out of scope

- Logging prints from By section or directly from Recently approved.
- A "Released to learner" step.
- CSV export.
- Showing batch events in Guardians › Audit log.
