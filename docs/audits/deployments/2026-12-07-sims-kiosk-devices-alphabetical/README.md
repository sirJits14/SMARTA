# Production deployment: Kiosk devices listed alphabetically (SIMS hosting)

On December 7, 2026 (09:07 local time; 2026-12-07T01:07Z), the user asked for the Guardians → Kiosk devices list to be
in alphabetical order (PR #132) and for it to be deployed to SIMS. Claude prepared and verified the build, and the user
published it from their own PowerShell terminal with `deploy-sims.ps1`.

**Hosting only:** `hosting:sims`, project `bnhs-sims`, site `bnhs-sims`. No functions, rules, indexes or Parent App were
touched.

| | |
|---|---|
| Release | `1796605624684000`, 2026-12-07T01:07:04Z, version `5791629c536d0066` |
| Message | "Kiosk devices: list alphabetically by label (PR 132)" |
| Main script | `assets/index-RpNoCjo9.js`, 71 build files |
| Previous release | `1796598590450000` (2026-12-06T23:09Z, version `24cb9515a0d7c403`, PR #131 0.8mm dashes), main `assets/index-C0Xym2At.js` |
| Source | PR #132 head `751f5bf` (base master `b560f2d`), merged as `0194e9e` before publishing |

## Change

`visibleKiosks` (`src/lib/kioskPresence.js`) now sorts non-deleted kiosks A→Z by label. The sort ignores case and compares
numbers by value (`Gate2` before `Gate10`). Identical labels fall back to the device id, so duplicates keep a fixed order.
Both the Kiosk devices table and the Scan log **Device** filter use this helper, so both are alphabetical. Deactivated
devices sort in with the others by name.

## How the build was made

1. **Base:** the newest live SIMS release (PR #131). Its tree is the git-ignored
   `.claude/worktrees/saved-by-batch-printing-borders-42d5d0/.superpowers/releases/idcard-dash08b/sims/tree`.
   - It was copied (`robocopy /E /XJ`, without `node_modules` and the dist folders) into this worktree's git-ignored
     `.superpowers/releases/kiosk-sort/sims/tree`. The original was not modified.
   - `tree/sims/node_modules` is a junction to the main checkout's `node_modules`. Remove it with `.Delete()`, never
     recursively.
2. **Baseline:** built the unchanged tree with the main `.env` loaded into the build process only. It is **71/71
   byte-identical to live** (`sims-baseline-verification.json`, via `verify-hosting.mjs`), main `index-C0Xym2At.js`.
3. **Patch:** `pr132-src.patch` = `git diff --binary b560f2d 751f5bf -- src`. It changes 2 files:
   `src/lib/kioskPresence.js` and its test.
   - The tree's copies of both files equalled `b560f2d`, and the patch applied cleanly with `git apply`. Both files then
     equal `751f5bf` exactly.
4. **Tests in the tree:** `vitest run src`: 85 files, **762 tests passed**.
5. **Build checks:**
   - Release build: main `index-RpNoCjo9.js`, 71 files.
   - The reCAPTCHA site key is in 1 script (`ui-DTytYPZt.js`).
   - There are no emulator addresses (`check-bundle.mjs`).
   - Hash-normalised diff (`build-diff.txt`): only `kioskPresence-*.js` changed (1,005 B → 1,155 B). The other 69 assets
     are identical after normalisation.
6. **Before publishing:** live was still `index-C0Xym2At.js`. 51/71 files already matched; the other 20 differed only
   through hashed-name churn, which is expected.

## Publishing

- **First attempt failed before anything was uploaded:** "Deploy target sims not configured for project bnhs-sims". The
  firebase CLI reads `.firebaserc` from the folder that holds `--config`. The previous kit kept a copy there, but this
  kit's copy step had brought only the named scripts. The same `.firebaserc` as the repo's (`sims` → `bnhs-sims`) was
  added to the kit (it is in this record). Live stayed on `index-C0Xym2At.js`.
- The second run of `deploy-sims.ps1` repeated all of its checks and published.

## Verification after publishing

- `deploy-sims.ps1` byte-checked live itself (`sims-live-verification.json`, 01:07:32Z): **71/71 MATCH**, main
  `assets/index-RpNoCjo9.js`.
- Claude repeated the check independently with `verify-live.mjs` (`sims-live-verification-claude.json`) and also got
  71/71.
- The read-only release listing shows `1796605624684000` as the newest DEPLOY.

## Rollback

Firebase console > Hosting (bnhs-sims) > Release history > `1796598590450000` (PR #131, main `index-C0Xym2At.js`).

## Not verified

- No signed-in browser check of the Kiosk devices page. App Check rejects automated browsers against production.

## Next SIMS release

Start from `.claude/worktrees/kiosk-devices-alphabetical-75b5ad/.superpowers/releases/kiosk-sort/sims/tree`, and copy the
kit's `.firebaserc` along with the scripts. Live main is `index-RpNoCjo9.js`.
