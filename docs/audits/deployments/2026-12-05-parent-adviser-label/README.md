# Record: "Adviser" instead of "School" in Use the app as (PR 123)

Published 2026-12-05 from Claude's session with `npm run deploy:parent` after the user merged
[#123](https://github.com/sirJits14/SMARTA/pull/123). This was a Parent-only change, so only `hosting:parent` was deployed.
SIMS hosting, functions, Firestore rules and indexes were not touched.

| | |
|---|---|
| Source | `origin/master` `628e3209f51ce75d96ade223132fca0460e4f274` (squash of PR 123), detached checkout, clean `parent/` and `shared/` |
| Change | `modeSchool` in `parent/src/strings.js`: `'School'` becomes `'Adviser'` (Settings › Use the app as row value and the mode picker page). The hint is unchanged. |
| Includes PR #74 UI/UX | yes (checked by `scripts/buildParentRelease.mjs`) |
| Env | `PARENT_ENV_DIR` = the main checkout's `parent/` (production `VITE_` values, emulators off, no debug token) |
| Initial load | 221.9 KB gz of 260 KB |

## Baseline before deploying

The Hosting releases list showed the learner rows release (PR 121; its record is on branch `claude/learner-rows-record`) as the latest
(version `634d6a87c0cbf98f`, 2026-12-05T01:10:30Z, main `index-Be3qS-z4.js`). No unrecorded release was newer.

## Result

- Release `1796435242565000`, version `d715cef4169bac5f`, 2026-12-05T01:47:22Z,
  message "Parent App: Adviser instead of School in Use the app as (PR 123, 628e320)".
- Main script `/assets/index-CU3x1iKW.js`, 68 files.
- **68/68 files match** the new build byte for byte (SHA-256), and the live `/` matches `index.html`:
  [parent-hosting-verification.json](parent-hosting-verification.json).
- The shipped `strings-GFlSEWko.js` contains ``modeSchool:`Adviser` ``, and the App Check reCAPTCHA site key is in
  the Firebase chunk.

Verified by the user on 2026-12-05: the signed-in app on their phone shows **Adviser** under Settings › Use the app as.
