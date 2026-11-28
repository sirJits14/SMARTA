# Deployment record: switch for adviser temporary pass requests

Published 2026-11-28, 15:42–15:44 UTC (23:42–23:44 Manila), project `bnhs-sims`. The user ran every step with
`publish.ps1`; production was checked again afterwards (read-only).

Source: SMARTA `master` `c85657f` (PR 111). Based on the live line from `../2026-11-28-temp-pass-requests/`.

## Result

| Step | Published | Before | After |
|---|---|---|---|
| Functions | `requestTempPassesFn`, `getTempPassRequestsFn`, by name | revisions `-00001-qen`, `-00001-leg` | `requesttemppassesfn-00002-kud`, `gettemppassrequestsfn-00002-bac`; 88 functions, no other function updated |
| Parent hosting | fresh build of `c85657f` by its release script | version `7d96a7a961a7678d` | version `b23425f6b6bca5b4`, 61/61 files match (`parent-live-verification.json`); initial load 221.0 KB gz (limit 260 KB) |
| SIMS hosting | 2026-11-28 release tree plus PR 111 (`port-sims.mjs`: 6 files replaced, 2 added) | version `bd77dc983b08d1e8` | version `b6a175064d7c1eb5`, 71/71 files match (`sims-live-verification.json`) |

Order used: functions, Parent, SIMS. Not published: Firestore rules (still ruleset `aac1e3ad`), indexes,
kiosk, every other function.

## What production runs now (bases for the next release)

- **Rules:** unchanged: `../2026-11-28-temp-pass-requests/firestore.rules`.
- **Functions:** the two names above come from the school-family backend preparer on `c85657f`. All others are
  as in the previous record.
- **SIMS:** the previous release tree plus `port-sims.mjs`; `staffQueries` is still left out.
- **Switch:** `settings/app.passRequestsEnabled`; missing means on. This release did not write it.

## Checks

Before publishing: functions tree 184 unit tests; emulator 685 passed, 10 held tests skipped, 1 failed on the
5 s time limit (`sectionEditing.test.js`, "two coordinators move sections concurrently", untouched by this
release; with a 60 s limit it passes in 3.5–7.5 s here and in the previous live tree) (`emulator-tests.log`).
SIMS tree 1073 tests. The live source of both functions differed from the prepared tree only by this feature
(`live-vs-prepared.diff`).

## Not yet verified in production

The button and the status line in a browser; disabling requests and seeing the closed screen as an adviser;
that waiting requests can still be printed or declined while off; enabling again and filing a request. The
unverified items from the previous record also remain.

## Rollback

Press **Enable requests** first if requests are off. Hosting: Firebase console > Hosting > Release history >
the "before" version. Functions: Cloud Run > the function > Revisions > send traffic to the "before" revision.
