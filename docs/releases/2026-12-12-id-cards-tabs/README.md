# ID Cards tab organization — release checklist

Spec: `docs/superpowers/specs/2026-12-12-id-cards-tab-organization-design.md`.
Plan: `docs/superpowers/plans/2026-12-12-id-cards-tab-organization.md`.

## What ships

SIMS hosting only (`hosting:sims`). No rules, indexes, functions, Parent App or kiosk change.

## Base tree

Never deploy a root build of `master`. Start from the live SIMS release tree recorded in
`docs/audits/deployments/2026-12-11-temp-pass-new-layout/` (the 2026-12-10 release tree plus PR 136),
and port this change onto it with the same recipe (`port-sims.mjs`, `port-report.json`), as that record
describes.

## Files to port

`git diff --stat f347531 HEAD -- src tests` on the branch is the authoritative list. Check it before porting.

Added:
- `src/lib/idCardTabs.js`
- `src/pages/idCards/useRequestList.js`, `RequestParts.jsx`, `PassRequestTable.jsx`
- `src/pages/idCards/PassApproveTab.jsx`, `PassPrintTab.jsx`, `PassHistoryTab.jsx`, `QrHistoryTab.jsx`
- their tests: `src/lib/idCardTabs.test.js`, `src/pages/IDCardsPage.test.js`,
  `src/pages/idCards/{RequestParts,PassRequestTable,PassApproveTab,PassPrintTab,PassHistoryTab,QrHistoryTab}.test.js`

Changed:
- `src/pages/IDCardsPage.jsx`
- `src/pages/idCards/QrRequestsTab.jsx`, `ApprovePasses.jsx`, `PassPrintParts.jsx`, `TempPassesTab.jsx`, `RecentlyApprovedTab.jsx`
- `src/lib/idCardBatchLog.js`, `src/lib/idCardQueue.js`
- comments only: `src/data/settings.js`, `src/pages/idCards/RequestSwitch.jsx`
- tests: `QrRequestsTab.test.js`, `ApprovePasses.test.js`, `TempPassesTab.test.js`, `RecentlyApprovedTab.test.js`,
  `src/lib/idCardBatchLog.test.js`, `src/lib/idCardQueue.test.js`

Removed:
- `src/pages/idCards/PassRequestsTab.jsx`, `src/pages/idCards/PassRequestsTab.test.js`

Browser previews (not part of the hosting bundle; port them only if the tree keeps `tests/browser/`):
- added: `tests/browser/id-cards-fixture.js`, `id-cards.config.mjs`, `id-cards.html`, `id-cards.jsx`
- changed: `tests/browser/README.md`, `registrar-fixture.js`, `registrar-recovery.jsx`

## Before deploying

- All SIMS tests pass in the prepared tree.
- The bundle contains the reCAPTCHA site key (grep the built JS for the `6L…` key) before publishing.

## After deploying

- Verify the live HTML and every asset against the new build, and record the result and source revision
  under `docs/audits/deployments/2026-12-12-id-cards-tabs/`.
- Sign in as an administrator: the switch shows both groups with counts; To approve, To print and
  Reprint requests list what the old Requests and QR requests tabs listed.
- Sign in as a Grade Level Coordinator: Temporary pass tabs only, opening on To approve (in a browser with no
  saved tab), own grade only.
- Sign in as a Logistic Operator: To print, Print by section and Request history only.
