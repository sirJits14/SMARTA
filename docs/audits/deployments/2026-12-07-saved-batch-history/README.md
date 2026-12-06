# Saved batch history release (PR 128), 2026-12-07 (Manila)

Published from this machine by Claude after the user asked to "Deploy the release now" (spec
`docs/superpowers/specs/2026-12-06-saved-batch-history-design.md`, merged as `30ecf3e`). Release time in UTC:
2026-12-06 16:0x–16:13. The Parent App is unchanged.

## Order and result

| # | Step | Result |
|---|---|---|
| 1 | Firestore rules | ruleset `aac1e3ad…` → `f001ddda-56c4-483b-9e1d-289bef814cb4`. The new file is the live rules plus only the `validBatchLog` function and the `id_card_batch_log` match (`released-firestore.rules`); the live file equals it byte for byte. |
| 2 | Indexes | 4 `id_card_batch_log` indexes created (39 → 43 total), all READY before the next step. |
| 3 | Seed | `node functions/scripts/seedBatchLog.mjs bnhs-sims`: dry run 14 added / 151 printed / 0 skipped, then `--apply` wrote the same. A second run reported every entry "Already seeded". Run before functions and SIMS went live, so nothing was logged twice. |
| 4 | Functions (by name, 97 stay 97) | `approveQrReprintFn` 00002-bir → 00003-jop, `declineQrReprintFn` 00002-qaq → 00003-cis, `expireLinksJob` 00016-tiz → 00017-nit. |
| 5 | SIMS hosting | version `eee670f8067128ae` → `086f521e71091df9`, main `/assets/index-Tv1H9tY4.js`, 71/71 files byte-identical to the build (`sims-live-verification.json`). reCAPTCHA key in 1 script, no emulator addresses. |

## What was built from

- Functions tree = the 2026-12-05 live tree (`qr-queued-print/functions/backend`) + `functions/src/handlers/qrReprints.js`,
  `functions/src/handlers/scheduled.js` and `shared/idCardBatchLog.js` from PR 128. The first two were byte-identical to
  pre-PR master before the port.
- **Not released:** `resolveLearnerRequestFn`. The live copy of `learnerRequests.js` differs from master and has no
  `id_card_approved` write, so PR 128's `requestedByName` change (and `approvedCards.js` / `approvedCardBackfill.js`) did not
  ship. Effect: entries added from Recently approved show Added by and Approved by but no "asked by" until that function is
  released. SIMS tolerates the missing field.
- SIMS tree = the 2026-12-05 live tree (`qr-queued-print/sims/tree/sims`, 71/71 against live before use) + PR 128's SIMS files,
  `shared/idCardBatchLog.js` and the 4 indexes in the tree's `firestore.indexes.json`. Tree tests: 103 files, 1111 passed.
  Hash-normalised diff against the live build: remaining differences are bundler import aliases (checked on an unrelated chunk).
- Release rules checked in the Firestore emulator (`SIMS_RULES_PATH`): `idCardBatchLog`, `idCardBatch`, `idCardApproved`,
  `qrReprints` rules tests, 29 passed. Functions emulator tests `qrReprints` + `scheduled` in the release tree: 40 passed.

## Rollback

- Hosting: Firebase console > Hosting > Release history > `eee670f8067128ae`. Old SIMS keeps working with the new rules (it just
  doesn't log).
- Functions: Cloud Run > each function > Revisions > the `-00002-bir`, `-00002-qaq`, `-00016-tiz` revisions.
- Rules: previous ruleset `aac1e3ad-f121-418b-801c-8b60137450f8`. Do not roll the rules back while the new SIMS is live: every add,
  remove, clear and print would be refused.
- The 165 seeded log entries and the 4 indexes can stay.

## Not verified

- A signed-in click-through of the live Saved batch tab (adding, removing, printing writes one log entry each).
- A real QR approve/decline writing its entry in production; the nightly cleanup deleting old entries.
