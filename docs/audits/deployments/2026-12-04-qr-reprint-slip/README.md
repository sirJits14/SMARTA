# Prepared release: QR reprint requests and adviser-made activation slips (PR 115)

Prepared and published 2026-12-04 by the user running `publish.ps1` steps from their own PowerShell (Claude prepared and verified).

Source: SMARTA `master` `624ede4` (PR #115, squash). Live bases when prepared: SIMS `7735eb1ae2ea4c2e`
(main `index-BPb68Yba.js`, 71 files), Parent `b23425f6b6bca5b4`, 88 functions, 37 indexes (all READY),
Firestore ruleset `aac1e3ad`. The kiosk is untouched.

## Publish, one step at a time, in this order

`powershell -ExecutionPolicy Bypass -File ".\publish.ps1" <step>` — steps: `indexes`, `functions`, `sims`, `parent`.
Each step checks production is still as expected and the prepared files are unchanged, asks for `Y`,
publishes only that item, then verifies it. Stop if a step reports a failure.

| Step | Publishes | Based on (live when prepared) |
|---|---|---|
| indexes | 2 `qr_reprint_requests` composite indexes (adds only); waits until READY | 37 indexes |
| functions | 7 new: `requestQrReprintsFn`, `withdrawQrReprintFn`, `getQrReprintRequestsFn`, `listQrReprintRequestsFn`, `approveQrReprintFn`, `declineQrReprintFn`, `reissueClassActivationCodeFn`; and `onStudentWritten` (closes approved QR requests when a card is printed) | 88 functions; `onstudentwritten-00001-nej` |
| sims | live 2026-12-02 tree + QR requests tab (administrators only) | version `7735eb1ae2ea4c2e` |
| parent | fresh build of merged master via `npm run deploy:parent` | version `b23425f6b6bca5b4` |

**No rules step.** The only rules change in the PR is two explicit `allow read, write: if false` matches for
`qr_reprint_requests` and `qr_reprint_locks`; live rules already deny every collection without a match.

Why this order: the SIMS tab reads the new indexes (wait for READY); the Parent buttons call the new functions.
SIMS before Parent so administrators can answer as soon as advisers can ask. Nothing breaks if Parent is
published late: advisers just don't see the new buttons yet. `reissueClassActivationCodeFn` needs no SIMS change.

## What changed for users

- Parent App, Class tab: adviser taps a learner's name, **New activation slip** (reason required, old slip stops
  working, linked parents stay linked, slip shown once with Save image / Print). **Request QR reprint**
  (Lost/Damaged, only for learners whose official card was already printed; 1 open request per learner,
  40 per adviser).
- SIMS ID Cards, administrators only: **QR requests** tab (Approve adds the learner to Saved batch, Decline
  needs a reason). Printing the card from Saved batch or By section closes the request and notifies the adviser.

## Checks done while preparing

- Functions tree (`functions/backend`, the 2026-11-28 switch tree; its `index.js`, `callable.js` and `codes.js`
  were byte-identical to master before PR 115, so PR 115's versions plus 4 new handler/shared files and 2 new
  tests were copied in): 184 unit tests; emulator suite 716 passed, 10 held tests skipped
  (`functions/emulator-tests.log`). `firebase deploy --dry-run` by name resolves all 8 functions.
- `onStudentWritten` moves from the 2026-11-27 source to this tree: `functions/live-vs-prepared-onStudentWritten.files.txt`
  lists the differing files. They are the 2026-11-28 pass-request changes already live in `requestTempPassesFn` and the
  other functions deployed that day, plus this release.
- SIMS tree (`sims/tree/sims`): rebuilt the live base first (`authErrors` overlay) = **71/71 files match live**.
  Then ported the QR tab: 5 files copied, `IDCardsPage.jsx` and `TempPassesTab.test.js` hand-edited (the live tree has
  the Recently approved tab, so the new tab sits after Saved batch). 100 test files / 1086 tests pass. Build: reCAPTCHA
  key present, no emulator addresses, `camera=(self)` kept. Hash-normalised diff against the live build
  (`sims/diff-dist.mjs` from the 2026-12-02 record): 69 identical, 1 different (`IDCardsPage` chunk).
  `firebase deploy --dry-run` for `hosting:sims` and `firestore:indexes` resolves.
- Parent: PR 115 branch built before merge (221.4 KB of 260 KB initial load); the deploy rebuilds from `origin/master`.

## Published and verified (2026-12-04)

| Step | Result |
|---|---|
| indexes | 2 `qr_reprint_requests` indexes READY; 39 indexes live |
| functions | 7 new functions ACTIVE; `onStudentWritten` now `onstudentwritten-00002-bit`; 95 functions live |
| sims | Hosting version `a5b243287a95bb5d` (06:34 UTC), main `index-B4CpmYh8.js`; 71/71 files match the build (`sims-live-verification.json`) |
| parent | Hosting version `7379cb2e1efbdcf7` (06:35 UTC), main `index-BfN7RNZB.js`, built from master `624ede4`; 66/66 files match (`parent-live-verification.json`) |

Rules, kiosk: unchanged (ruleset `aac1e3ad`).

## Not tested live

A real adviser filing a QR request, Approve against the real indexes, printing a card and the pick-up notice,
making and printing a slip on A4. The browser check was on emulators (print dialog step simulated).

## Rollback

- Hosting: Firebase console > Hosting > Release history > SIMS `7735eb1ae2ea4c2e`, Parent `b23425f6b6bca5b4`.
- Functions: Cloud Run > `onStudentWritten` > Revisions > `onstudentwritten-00001-nej`; the 7 new functions can stay.
- Indexes: leave them.

## Notes for later releases

Live SIMS tree = `.superpowers/releases/qr-reprint-slip/sims/tree/sims` in worktree `student-qr-activation-reprint-da859e`
(git-ignored); live functions base = its `functions/backend`.
