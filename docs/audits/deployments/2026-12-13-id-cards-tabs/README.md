# Deployment record: ID Cards in two groups with tabs by step

Published 2026-12-12 22:12:54 UTC (2026-12-13, 06:12 Manila), project `bnhs-sims`, SIMS hosting only. The user ran
`publish.ps1`.

Source: SMARTA `master` `48f64d3` (PR 138). Based on the live line from `../2026-12-11-temp-pass-new-layout/`.
Checklist: `docs/releases/2026-12-12-id-cards-tabs/README.md`.

## Result

| Step | Before | After |
|---|---|---|
| SIMS hosting | version `dd470c7ca69cc8db`, `index-BLIxga-B.js`, 75 files | version `c0b1261fcb839a25`, `index-DP0baIWq.js`, 75/75 files match (`sims-live-verification.json`, checked again independently afterwards) |

Not published: Firestore rules, indexes, Storage, functions, the Parent App and the kiosk.

## What production runs now (base for the next SIMS release)

The 2026-12-10 release tree plus `port-sims.mjs` and `hand-port.mjs` (`port-report.json`: 12 files replaced, 20
added, 2 removed, 6 hand-ported). The tree is in the git-ignored kit
`.superpowers/releases/id-cards-tabs/sims/tree/sims/` of worktree `id-tab-organization-098bfd`; copy that kit's
`.firebaserc` and `firebase.id-cards-sims-release.json` with it. Rules and functions are as in the earlier records.

The live tree has no `useStaffCollectionResource`, so `IDCardsPage.jsx` keeps the live tree's own pass queries, and
`TempPassesTab.test.js` and `IDCardsPage.test.js` are adapted to match. `tests/browser/README.md` and
`registrar-fixture.js` were not ported (not shipped).

## Checks

Before publishing: 1243 tests in 117 files passed in the release tree; the build holds the reCAPTCHA key in exactly
one script, has no local addresses and keeps `camera=(self)`. Against the previous live build (`build-diff.txt`) only
the ID Cards page holds different code: CodesTab, LinksTab and slipIssue match once import names are ignored
(`chunk-compare.mjs`), GuardiansPage, SectionsPage and index match in shape once preload lists and minified names are
ignored (`chunk-shape.mjs`), and two shared chunks were regrouped. CI passed on PR 138 and on `48f64d3`.

## Notes

PR 138 was merged while its CI run was still on the rules emulator step; the run passed.

## Not yet verified in production

Signing in as an administrator, a Grade Level Coordinator and a Logistic Operator to check the tabs and counts the
checklist lists; approving, preparing and printing from the new tabs against the real functions; printing on paper.

## Rollback

Firebase console > Hosting > bnhs-sims > Release history > `dd470c7ca69cc8db`.
