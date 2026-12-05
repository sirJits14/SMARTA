# Production deployment: QR Code on its way, Waiting for print, QR Code printing is done (PR #126)

Published 2026-12-05 by the user, running the three steps of `publish.ps1` from their own PowerShell (Claude prepared the
release and verified it read-only afterwards). Source: PR #126 merged to `master` as `51f9bdf`
(it also carried the then-unmerged PR #98, ID Cards Recently approved, which was already live since 2026-10-30).
Spec: `docs/superpowers/specs/2026-12-05-qr-queued-waiting-for-print-design.md`.

## What changed for users

- Parent App, adviser's Request QR reprint: a learner already in SIMS Recently approved or the Saved batch cannot be
  ticked and shows **QR Code on its way**. Sent requests shows an automatic **Waiting for print** row, then
  **QR Code printing is done** with the print date once the card prints. A printed real request shows the same chip.
- The adviser of the learner's section gets the "QR card for {name} is ready" inbox message when a queued card prints.
- SIMS ID Cards, Recently approved and Saved batch: **Mark as printed?** says advisers will see QR Code printing is done;
  afterwards it shows "Printed. N advisers will be told." By section is unchanged.

## Order and results (all verified live, read-only)

| Step | Result | Based on |
|---|---|---|
| parent | Hosting version `57755c2de5b0761b` (14:04 UTC), main `index-D9InMaWk.js`; 68/68 files match the build (`parent-live-verification.json`) | `d715cef4169bac5f`, `index-CU3x1iKW.js` |
| functions | `getQrReprintRequestsFn` `-00003-xiv`, `requestQrReprintsFn` `-00003-gis`, new `onIdCardBatchDeleted` `-00001-qos` and `onIdCardApprovedDeleted` `-00001-yoh` (14:09 UTC); 97 functions | 95 functions; both changed functions at `-00002` |
| sims | Hosting version `eee670f8067128ae` (14:37 UTC), main `index-Dh9wd_z4.js`; 71/71 files match (`sims-live-verification.json`) | `a5b243287a95bb5d`, `index-B4CpmYh8.js` |

Parent went first because the old Parent bundle shows blank chips for the new `queued` and `done` rows. No rules or
indexes step: the live ruleset (`aac1e3ad`, unchanged) has no catch-all, so `qr_print_notices` is closed to clients by default,
and its query uses equality filters only. The explicit `qr_print_notices` rule is in master's `firestore.rules`.

## Prepared and checked before publishing

- Functions tree = live base (2026-12-05 `learner-rows` tree) + PR #126 files; base files were identical to pre-PR master
  before the port. Emulator suite in the tree: 730 passed, 10 held skipped. A `firebase deploy --dry-run` found all four names
  and stopped only at the retry-policy question (answered `y` when publishing). `manifest.json` pinned 129 files.
- SIMS tree = live 2026-12-04 tree (71/71 matched live) + PR #126's SIMS files. Tree tests 100 files, 1088 passed.
  Build: reCAPTCHA key in 1 script, no emulator addresses. Hash-normalised diff against the live base (`norm-diff.mjs`):
  68 identical, 2 changed chunks (`IdCardPrintConfirm`, `IDCardsPage`). Pinned 73 files.
- Parent: the script refuses unless PR #126 is on `origin/master`; built fresh from master via `npm run deploy:parent`.

## Not tested live

A real adviser seeing "Waiting for print" against production data, and a real print producing the done row and the inbox
message. Browser checks were on local emulators only. App Check blocks automated browsers in production, so this needs a
person on a real device: queue a learner, open Request QR reprint as that class's adviser, print from Saved batch, reopen.

## Known gaps (not blockers)

- Printing a learner from By section leaves any Saved batch entry behind, so that learner keeps showing Waiting for print
  until the Admin removes the entry (existing SIMS behaviour, now visible to advisers).
- An already-open Request QR reprint sheet does not refresh when a print lands.
- The `queued` and `done` chips use the base chip style.

## Rollback

Roll the functions back before the Parent App: the old Parent shows blank chips against the new functions.
Functions: Cloud Run > `getQrReprintRequestsFn` / `requestQrReprintsFn` > Revisions > the `-00002` revisions
(`getqrreprintrequestsfn-00002-yib`, `requestqrreprintsfn-00002-mav`); the two new triggers can stay or be deleted.
Hosting: Firebase console > Hosting > Release history: Parent `d715cef4169bac5f`, SIMS `a5b243287a95bb5d`.

## Notes for later releases

Live functions base = `.superpowers/releases/qr-queued-print/functions/backend`; live SIMS tree =
`.superpowers/releases/qr-queued-print/sims/tree/sims` (both in worktree `parents-app-adviser-term-bd8c72`, git-ignored).
PR #98 can be closed: its contents are in master through PR #126.
