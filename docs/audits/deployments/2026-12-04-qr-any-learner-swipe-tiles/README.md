# Record: three follow-ups to the QR reprint release (PR 117, 118, 119)

Published 2026-12-04, after [2026-12-04-qr-reprint-slip](../2026-12-04-qr-reprint-slip/README.md), by the user running each
script from their own PowerShell (Claude prepared and verified). The kiosk, SIMS hosting, Firestore rules and indexes
were not touched by any of the three.

| # | PR (squash commit on `master`) | What changed | Published |
|---|---|---|---|
| 1 | [#117](https://github.com/sirJits14/SMARTA/pull/117) `e29cc9f` | Advisers can request a QR reprint for any active learner with an LRN; a SIMS print record is no longer required | 6 functions, by name |
| 2 | [#118](https://github.com/sirJits14/SMARTA/pull/118) `3a8e130` | Parent App sheets close with a swipe down | `hosting:parent` |
| 3 | [#119](https://github.com/sirJits14/SMARTA/pull/119) `c1dc245` | Class tab options become one row of icon tiles | `hosting:parent` |

## 1. Any learner can be requested (PR 117)

User's choice after an adviser could not tick a learner whose official card had no SIMS print record ("QR card not
printed yet"). `shared/qrReprints.js` no longer blocks on `isOfficialCardPrinted`; the other blockers
(for example no LRN, not active, a request already open) are unchanged and listed in that file. The Parent and SIMS
"not printed" labels are now unused, so neither hosting site was republished.

Script: `publish-functions.ps1` (kit `qr-reprint-any-learner`). It checked 95 functions live and each of the six at
revision `-00001-`, that 127 prepared files were unchanged, asked for `Y`, then deployed **by name** (never
`--only functions`) and confirmed a new ACTIVE revision for each:

| Function | Before | After |
|---|---|---|
| requestQrReprintsFn | `requestqrreprintsfn-00001-bot` | `requestqrreprintsfn-00002-mav` |
| withdrawQrReprintFn | `withdrawqrreprintfn-00001-ley` | `withdrawqrreprintfn-00002-yeh` |
| getQrReprintRequestsFn | `getqrreprintrequestsfn-00001-quy` | `getqrreprintrequestsfn-00002-yib` |
| listQrReprintRequestsFn | `listqrreprintrequestsfn-00001-kap` | `listqrreprintrequestsfn-00002-mah` |
| approveQrReprintFn | `approveqrreprintfn-00001-dap` | `approveqrreprintfn-00002-bir` |
| declineQrReprintFn | `declineqrreprintfn-00001-qav` | `declineqrreprintfn-00002-qaq` |

95 functions live before and after. The live source was also compared with the kit afterwards and matched.
Verified by the user: an adviser can now tick a learner who has no SIMS print record.

## 2. Swipe down to close sheets (PR 118)

New hook `parent/src/hooks/useSwipeToClose.js`, used by `Sheet.jsx` and `FlagSheet.jsx`. The drag starts only when the sheet
is scrolled to its top and not on a text area, select or range input; it closes at a quarter of the sheet height (at most
120 px) or on a quick flick; a sheet that asks "Close without saving?" slides back. Not disabled while a send is in progress.

Script: `publish-parent-swipe.ps1`. Checked that `master` had no Parent changes newer than `3a8e130` and that the live app was
`index-BfN7RNZB.js`, then ran `npm run deploy:parent` (fresh build of `origin/master`, 221.4 KB of 260 KB initial load).

Result: Hosting version `7ffa33bd2199508c`, main `index-DIl_2tlL.js`, **67/67 files match** the build
(`parent-live-verification-swipe.json`, checked 15:12 UTC).

## 3. Class tab options as icon tiles (PR 119)

`ClassActions.jsx` renders one row of equal tiles (Add learner, Photos, Temp pass, QR reprint, SF2), a Requests tile with a
count badge while requests wait, and a dimmed SF2 tile that explains itself on tap. New `qr` icon. Styles in `ClassTab.css`
use existing theme tokens only. `ClassTab.jsx` is unchanged. Spec and plan: `docs/superpowers/specs/` and `plans/`
dated 2026-12-04.

Script: `publish-parent-tiles.ps1`. Checked that `master` had no Parent changes newer than `c1dc245` and that the live app was
`index-DIl_2tlL.js`, then ran `npm run deploy:parent` (fresh build of `origin/master`, 221.5 KB of 260 KB initial load).

Result: main `index-BQTqowc8.js`, **67/67 files match** the build (`parent-live-verification-tiles.json`, checked 15:35 UTC);
the live `ClassTab` stylesheet (`ClassTab-BcMIZyF5.css`) contains the tile and badge rules. The hosting version id was not
recorded. PR CI (`test`) passed (3m32s); it was still running when the PR was merged.

## Checks done while preparing

- PR 117: `shared/qrReprints.test.js` and `functions/test/emulator/qrReprints.test.js` updated for the new rule; PR CI passed.
- PR 118: 3 new unit tests; harness check with synthetic touch events only.
- PR 119: Parent suite 384/384; browser check on a temporary page at 320, 375 and 520 px, light and dark (single even row,
  SF2 tap shows the reason without calling the download, keyboard focus ring). Badge contrast 7.04:1 dark, 4.83:1 light.
  Below 340 px wide the labels drop to 11 px so "Requests" fits (one rule beyond the spec; reviewed).

## Not tested live

- Swipe to close with a real finger on a phone. The thresholds (a quarter of the sheet, at most 120 px; or 40 px at
  0.5 px/ms) came from the spec and were only exercised by synthetic events.
- The icon tiles on a real adviser account (the Class tab needs an adviser sign-in) and on a real phone.
- Known minor, left as is: a second tap on the dimmed SF2 tile is not announced again by screen readers; two old
  "requests waiting" strings are unused; the dimmed SF2 label has low contrast (disabled controls are exempt).

## Rollback

- Parent hosting: Firebase console > Hosting > Release history. Previous versions: before PR 119 `7ffa33bd2199508c`
  (PR 118); before PR 118 `7379cb2e1efbdcf7` (PR 115 release).
- Functions: Cloud Run > each function above > Revisions > the `-00001-` revision. The old revision restores the "card
  must have been printed in SIMS" rule.

## Notes for later releases

- Live Parent base is now main `index-BQTqowc8.js`; the next Parent script must expect it.
- Live functions base is the `qr-reprint-any-learner` kit's `functions/backend` (git-ignored, in worktree
  `student-qr-activation-reprint-da859e`); live SIMS tree is still the `qr-reprint-slip` kit's `sims/tree/sims`.
- `publish-functions.ps1` here needs its kit's `functions/backend` and `manifest.json` (not copied into this record);
  `check-live.cjs` and `manifest.mjs` are included for reference.
