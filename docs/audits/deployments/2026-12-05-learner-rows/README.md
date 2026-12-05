# Record: learner rows with formal names, A–Z Class list and the latest kiosk tap (PR 121)

Published 2026-12-05 (01:07–01:11 UTC), after [2026-12-04-qr-any-learner-swipe-tiles](../2026-12-04-qr-any-learner-swipe-tiles/README.md),
by the user running each script from their own PowerShell (Claude prepared and verified). Source: merged `master`
`a1d6311` ([#121](https://github.com/sirJits14/SMARTA/pull/121)); master CI (`ci`) passed on that commit. The PR's own `test`
check was still running when it was merged. SIMS hosting, the kiosk, Firestore rules and indexes were not touched.

| # | Step | Before | After |
|---|---|---|---|
| 1 | `getSchoolRosterFn`, by name | `getschoolrosterfn-00003-teq` | `getschoolrosterfn-00004-car` (ACTIVE, 95 functions live before and after) |
| 2 | `hosting:parent` | version `1c02775af57a14c7`, main `index-BQTqowc8.js` | version `634d6a87c0cbf98f`, main `index-Be3qS-z4.js`, **68/68 files match** the build |

## What changed

- Learner names read `Last, First M.` on Parent Home and the adviser's Class tab; the Class tab is one A–Z list (the three
  groups are gone); Home keeps boys then girls.
- The line under each name is the latest kiosk tap: today `Entered` / `Left` with the time; otherwise `Last tap: Left, 04:32 PM`
  with `Yesterday` or the date; never tapped `No tap yet`. A dot marks a learner whose latest tap today is an entrance.
  The Class tab shows an Absent / Late / Excused / Flagged badge and photos in the avatar circle (loaded only near the screen,
  four at a time). Names wrap to two lines; at 320 px the chevron is hidden on Class rows.
- `getSchoolRoster` adds `formalName`, `lastName`, `firstName` and, for today only, `lastTap` (read from `learners/{id}` in a
  read-only transaction because advisers cannot read that collection), sorted A–Z. `displayName` is kept. Shared logic is in
  `shared/learnerTap.js`.
- Spec and plan: `docs/superpowers/specs/` and `plans/` dated 2026-12-04.

## Step 1: function (kit `learner-rows`, `publish.ps1`)

Pre-flight read 95 functions live and `getSchoolRosterFn` at `-00003-teq`, and that 128 prepared files were unchanged
(`manifest.mjs`, `check-live.cjs` here). It deployed `functions:getSchoolRosterFn` only, by name (never `--only functions`;
master still holds the coordinator rollout). The prepared tree was the previous functions base plus `shared/learnerTap.js` and the
roster change in `src/handlers/sessionAttendance.js`; the live handler differs from master only by the legacy `attendanceGrade`
fallback, which was kept, and the live source was byte-identical to the prepared base before the port. After publishing, the
deployed source of `sessionAttendance.js` and `shared/learnerTap.js` was downloaded and matched the kit.
The deployed bundle also carries the tree's other files as of this release (for example `callable.js`, `codes.js`), as in earlier
by-name releases.

## Step 2: Parent App (`publish-parent.ps1`)

Checked that `master` had no Parent changes newer than `a1d6311`, that the new function revision was live (the script refuses
otherwise) and that the live app was `index-BQTqowc8.js`, then ran `npm run deploy:parent` (fresh build of `origin/master`,
221.9 KB of 260 KB initial load). The live `ClassTab` stylesheet contains the new row and 320 px rules; the live HTML loads
`index-Be3qS-z4.js`. Result: `parent-live-verification.json`, checked 01:11 UTC.

## Checks done while preparing

- Unit: shared 383, Parent 412, functions 184. Functions emulator `sessionAttendance.test.js` 31/31 (3 new roster-row tests), also
  run against the prepared release tree.
- Browser check on local emulators (375 and 320 px, light and dark): A–Z order incl. look-alike names, subtitles, dot, badges,
  Select mode, a past day, photo requests (only near the screen, never more than 4 at once), Home order. It found names cut to
  "Dela Cr…" at 320 px; fixed by wrapping names and hiding the chevron on Class rows at that width.

## Not tested live

- The new rows on a real adviser account and a real phone, and photos from production storage. The Class tab needs an adviser sign-in.
- Not re-checked in the browser after the last review fixes: the Flag link's focus ring (moved inside the row) and Home using the
  Manila date for "today".
- Never exercised: the removal-pending chip beside a name, a two-session (AM/PM) class, a class in an ended school year.
- Known minor, left as is: the screen-reader label for an earlier tap reads "04:32 PM Yesterday" (no comma); photo requests queued
  for rows that scroll away are not cancelled; a learner with a manual SIMS gate entry but no kiosk tap shows "No tap yet" beside
  a Flag link; the dot uses the app's teal primary colour rather than blue.

## Rollback

- Function: Cloud Run > `getSchoolRosterFn` > Revisions > `-00003-teq`. The old revision restores display-name order and no `lastTap`;
  the new Parent App then falls back to display names and the gate times, so it still works.
- Parent hosting: Firebase console > Hosting > Release history > `1c02775af57a14c7`.

## Notes for later releases

- Live Parent base is now main `index-Be3qS-z4.js` (hosting version `634d6a87c0cbf98f`); the next Parent script must expect it.
- Live functions base is the `learner-rows` kit's `functions/backend` (git-ignored, in worktree `student-qr-activation-reprint-da859e`).
  The live `sessionAttendance.js` has the `attendanceGrade` fallback that master lacks: port changes into it; never copy master's file.
  Live SIMS tree is still the `qr-reprint-slip` kit's `sims/tree/sims`.
- `publish.ps1` needs its kit's `functions/backend` and `manifest.json` (not copied into this record); `check-live.cjs` and
  `manifest.mjs` are included for reference.
