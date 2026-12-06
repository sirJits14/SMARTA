# Production deployment: 0.8mm dashed section borders again (SIMS hosting)

On December 7, 2026 (06:09 local time; 2026-12-06T23:09Z), the user asked for the Saved batch dash weight to go back to
0.8mm and for it to be released (PR #131). Claude prepared and verified the build, and the user published it from their
own PowerShell terminal with `deploy-sims.ps1`.

**Hosting only:** `hosting:sims`, project `bnhs-sims`, site `bnhs-sims`. No functions, rules, indexes or Parent App were
touched.

| | |
|---|---|
| Release | `1796598590450000`, 2026-12-06T23:09:50Z, version `24cb9515a0d7c403` |
| Message | "ID Cards: 0.8mm dashed section borders again (PR 131)" |
| Main script | `assets/index-C0Xym2At.js`, 71 build files |
| Previous release | `1796573587454000` (2026-12-06T16:13Z, version `086f521e71091df9`, PR #128 Saved batch history), main `assets/index-Tv1H9tY4.js` |
| Source | PR #131 head `8594c6a` (base master `389c408`). The PR was open at publish time. |

## Change

On Saved batch prints, card frames go from 0.5mm back to **0.8mm** dashed lines (`CARD_FRAME_MM`). Everything else is
unchanged: 30% section hue, double lines at seams, the solid, never-clipped color key, and the layout.

## How the build was made

1. **Base:** the newest live SIMS release (Saved batch history, PR #128). Its tree is the git-ignored
   `.claude/worktrees/save-batch-audit-logs-5e7302/.superpowers/releases/saved-batch-history/sims/tree`.
   - It was copied (`robocopy /XJ`, without the dist folders) into this worktree's git-ignored
     `.superpowers/releases/idcard-dash08b/sims/tree`. The original was not modified.
   - `tree/sims/node_modules` is a junction to the main checkout's `node_modules`. Remove it with `.Delete()`, never
     recursively.
   - The earlier 2026-11-26 ID card trees are superseded by this base.
2. **Baseline:** built the unchanged tree with the main `.env` loaded into the build process only. It is **71/71
   byte-identical to live** (`sims-baseline-verification.json`, via `verify-hosting.mjs`) and identical to that
   release's own `dist-tree`.
3. **Patch:** `pr131-src.patch` = `git diff --binary 389c408 8594c6a -- src`. It changes 2 files,
   `src/pages/idCardPrintLayout.js` and its test.
   - The tree's copies of both files equalled `389c408`, and the patch applied cleanly with `git apply`. Both files then
     equal `8594c6a` exactly.
   - Source hashes before and after differ in exactly those 2 paths.
4. **Tests in the tree:** 103 files, **1,111 tests passed**.
5. **Build checks:**
   - Release build: main `index-C0Xym2At.js`, 71 files.
   - The reCAPTCHA site key is in 1 script (`ui-DTytYPZt.js`).
   - There are no emulator addresses (`check-bundle.mjs`).
   - Hash-normalised diff (`build-diff.txt`): only `IdCardPrintConfirm-*.js` changed (12,651 B both). Its frame constant
     is `S=.5` in the baseline and `S=.8` in the new build; the key swatch stays `C=.8`. The other 70 files are identical
     after normalisation.
6. **Before publishing:** live was still `index-Tv1H9tY4.js`. 54/71 files already matched; the other 17 differed only
   through hashed-name churn, which is expected.

## Verification after publishing

- `deploy-sims.ps1` byte-checked live itself (`sims-live-verification.json`, 23:10:25Z): **71/71 MATCH**, main
  `assets/index-C0Xym2At.js`.
- Claude repeated the check independently with `verify-hosting.mjs` (`sims-live-verification-claude.json`) and also got
  71/71.
- The read-only release listing shows `1796598590450000` as the newest DEPLOY.

## Rollback

Firebase console > Hosting (bnhs-sims) > Release history > `1796573587454000` (Saved batch history, 0.5mm dashes, main
`index-Tv1H9tY4.js`).

## Not verified

- No signed-in browser check. App Check rejects automated browsers against production.
- Not checked on paper on the Brother DCP-T730DW.

## Next SIMS release

Start from `.claude/worktrees/saved-by-batch-printing-borders-42d5d0/.superpowers/releases/idcard-dash08b/sims/tree`.
Live main is `index-C0Xym2At.js`.
