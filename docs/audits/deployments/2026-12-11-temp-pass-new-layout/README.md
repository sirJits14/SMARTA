# Deployment record: new temporary ID pass layout and the principal's signature

Published 2026-12-10, 19:36–19:38 UTC (2026-12-11, 03:36–03:38 Manila), project `bnhs-sims`. The user ran every step with
`publish.ps1` (functions, SIMS, Parent, in that order). This record was written afterwards from read-only checks of
production.

Source: SMARTA `master` `37ff380` (PR 136). Based on the live line from `../2026-12-10-adviser-pass-printing/`.
Checklist: `docs/releases/2026-12-10-temp-pass-new-layout/README.md`.

## Result

| Step | Published | Before | After |
|---|---|---|---|
| Functions | `savePrincipalSignatureFn`, `removePrincipalSignatureFn`, `getPrincipalSignatureFn` (new); `getApprovedTempPassesFn` (changed) | 99 functions; `getapprovedtemppassesfn-00001-dux` | 102 functions, all four `ACTIVE`: `saveprincipalsignaturefn-00001-fon`, `removeprincipalsignaturefn-00001-geg`, `getprincipalsignaturefn-00001-yuz`, `getapprovedtemppassesfn-00002-hij` (`live-state-after.json`). No other function was updated. |
| SIMS hosting | 2026-12-10 release tree plus PR 136 (`port-sims.mjs`, `port-report.json`: 12 files replaced, 14 added, 1 test hand-ported) | version `d357c3fd6c200c45`, `index-DBL-SFkM.js`, 71 files | version `dd470c7ca69cc8db`, `index-BLIxga-B.js`, 75/75 files match (`sims-live-verification.json`, checked again independently afterwards) |
| Parent hosting | fresh build of `37ff380` by its release script | version `1f2b6fa6ecfd5b29`, `index-teUfVyeP.js`, 70 files | version `270633c772ac984b`, `index-YHB-F71J.js`, 73/73 files match (`parent-live-verification.json`, checked again independently afterwards); the files `index.html` loads are 227.5 KB gzip |

Order used: functions, SIMS, Parent. Not published: Firestore rules (still ruleset `f001ddda`; no rule matches
`settings/principal_signature`, so every client is denied), indexes, Storage, kiosk, `onScanEventCreated`, every other
function.

## What production runs now (bases for the next release)

- **Rules:** unchanged (ruleset `f001ddda`).
- **Functions:** the four names above come from the school-family backend preparer on `37ff380`; the other 98 are as in
  the earlier records.
- **SIMS:** the 2026-12-10 tree plus `port-sims.mjs`; `staffQueries` is still left out. The tree is in the git-ignored
  kit `.superpowers/releases/temp-pass-new-layout/sims/tree/sims/` of worktree `temp-student-id-pass-97a900`; copy that
  kit's `.firebaserc` and `firebase.kiosk-sort-sims-release.json` with it.
- **Parent:** built from merged `master` by `npm run deploy:parent` through `publish.ps1` (checkout `temp-pass-parent`).

## Checks

Before publishing: functions tree 184 unit and 791 emulator tests (10 held tests skipped, `emulator-tests.log`); SIMS
tree 1181 tests; on the branch, root 1329, Parent 463, rules 309 (7 skipped, none failed). The live source of
`getApprovedTempPassesFn` differed from the prepared tree only by this feature (`live-vs-prepared.diff`). Every file
ported into the SIMS tree equals `37ff380` byte for byte, including the three Poppins `.woff2` files (7884 / 8000 /
7816 bytes). The port script first mishandled those binary files; it was fixed and the tree rebuilt before anything was
published. The SIMS build keeps the reCAPTCHA key in exactly one script, has no local addresses and keeps
`camera=(self)`; `build-diff.txt` shows only the ID Cards, Settings, Students, `settings` and main chunks changed, plus
the new `photoCanvas` chunk and the fonts. Read-only pre-flight (`check-live.cjs`) passed before the functions step.

## Notes

- The pre-flight for the SIMS step failed when run by hand after the functions step, first on a request error to the
  Hosting API and then because SIMS was already the new release (all three steps had been run by then). Nothing was
  published by those checks.
- The real signature, learner photos and the artwork the layout follows are not in this repository.

## Not yet verified in production

An administrator uploading the signature in SIMS Settings (until then passes print with a space to sign by hand);
preparing a pass in SIMS and an approved pass in the Parent App with the signature; printing at 100 % (79.3 × 134.8 mm);
a real gate scan of a new-layout pass (the offline decoder could not read a full-size card picture) and of one in the
old layout; a learner without a photo showing "Attach photo"; saving the PDF on a phone and on a computer. Real
printing, Safari, Firefox and the phone share sheet were not tested at all.

## Rollback

Hosting (Parent first, then SIMS): Firebase console > Hosting > Release history > the "before" versions above.
Functions: Cloud Run > `getApprovedTempPassesFn` > Revisions > send traffic to `getapprovedtemppassesfn-00001-dux`; the
three new functions can stay unused, and the older Parent App ignores the extra `signature` field. To stop printing the
signature only, press **Remove** in SIMS Settings. QR codes do not change, so passes in either layout keep working.
