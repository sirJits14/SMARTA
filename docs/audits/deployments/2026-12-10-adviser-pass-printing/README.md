# Deployment record: advisers print approved temporary passes

Published 2026-12-10, 11:40–11:45 UTC (19:40–19:45 Manila), project `bnhs-sims`. The user ran every step with
`publish.ps1`; production was checked again afterwards (read-only).

Source: SMARTA `master` `523ccfe` (PR 134). Based on the live line from `../2026-12-07-sims-kiosk-devices-alphabetical/`
(SIMS) and `../2026-12-05-qr-queued-print-notices/` (Parent).

## Result

| Step | Published | Before | After |
|---|---|---|---|
| Functions | `approveTempPassRequestsFn`, `getApprovedTempPassesFn` (new); `requestTempPassesFn`, `getTempPassRequestsFn`, `listTempPassRequestsFn`, `fulfilTempPassRequestsFn`, `markTempPassRequestsPrintedFn`, `declineTempPassRequestFn` | 97 functions; the six at `-00002-kud`, `-00002-bac`, `-00001-mij`, `-00001-zir`, `-00001-suf`, `-00001-tic` | 99 functions. New: `approvetemppassrequestsfn-00001-haw`, `getapprovedtemppassesfn-00001-dux`. Changed: `requesttemppassesfn-00003-vus`, `gettemppassrequestsfn-00003-reh`, `listtemppassrequestsfn-00002-kuh`, `fulfiltemppassrequestsfn-00002-baz`, `marktemppassrequestsprintedfn-00002-bov`, `declinetemppassrequestfn-00002-ren`. No other function was updated (`live-state.json`). |
| SIMS hosting | 2026-12-07 release tree plus PR 134 (`port-sims.mjs`, `port-report.json`: 14 files replaced, 5 added, 1 test hand-ported) | version `5791629c536d0066`, `index-RpNoCjo9.js`, 71 files | version `d357c3fd6c200c45`, `index-DBL-SFkM.js`, 71/71 files match (`sims-live-verification.json`) |
| Parent hosting | fresh build of `523ccfe` by its release script | version `57755c2de5b0761b`, `index-D9InMaWk.js`, 68 files | version `1f2b6fa6ecfd5b29`, `index-teUfVyeP.js`, 70/70 files match (`parent-live-verification.json`); initial load 222.4 KB gz (limit 260 KB) |

Order used: functions, SIMS, Parent. Not published: Firestore rules (still ruleset `f001ddda`), indexes, kiosk,
`onScanEventCreated`, every other function.

## What production runs now (bases for the next release)

- **Rules:** unchanged (ruleset `f001ddda`; its source is in the 2026-12-06 saved-batch-history record).
- **Functions:** the eight names above come from the school-family backend preparer on `523ccfe`; the other 91 are as in
  the earlier records.
- **SIMS:** the 2026-12-07 kiosk-sort tree plus `port-sims.mjs`; `staffQueries` is still left out. The tree is in
  the git-ignored kit `.superpowers/releases/adviser-pass-printing/sims/tree/sims/` of worktree
  `temp-student-id-pass-97a900`; copy that kit's `.firebaserc` and `firebase.kiosk-sort-sims-release.json` with it.
- **Parent:** built from merged `master` by `npm run deploy:parent` through `publish.ps1` (checkout `temp-pass-parent`).

## Checks

Before publishing: functions tree 184 unit and 772 emulator tests (10 held tests skipped); SIMS tree 1139 tests; Parent
tests 458; root and shared suites passed on the merged branch. The live source of the six existing functions differed
from the prepared tree by this feature and by releases already live in other functions (QR reprints, adviser slips,
batch log, rate limits in `callable.js`), listed in `live-vs-prepared.diff`. Live SIMS was still byte-identical to the
kit's build (71/71) before the port. Read-only pre-flight (`check-live.cjs`) passed before each step.

## Notes

The first `parent` run stopped in Firebase's predeploy hook: its `git fetch origin master` got "Empty reply from
server" from GitHub (a brief network failure). Nothing was uploaded, the live Parent version was unchanged, and the
second run succeeded.

## Not yet verified in production

Everything in the checklist's "After release": an adviser asks to print two learners and a coordinator approves
them; Save PDF and Print from a phone and a computer; measuring a printed pass (85 × 134.8 mm, 1 × 1 inch photo);
a gate scan of a printed pass; a Lost approval refusing the old pass; a 40-pass run on a low-end phone; Logistic
Operator seeing "Needs approval" without controls. Real printing, Safari, Firefox and the phone share sheet were not
tested at all before release.

## Rollback

Hosting (Parent first, then SIMS): Firebase console > Hosting > Release history > the "before" versions above.
Functions: Cloud Run > each changed function > Revisions > send traffic to the "before" revision; the two new
functions can stay unused. While the older functions are live, waiting self-print requests are treated as office
requests. Approved requests stay in the data and the passes already issued keep working at the gate.
