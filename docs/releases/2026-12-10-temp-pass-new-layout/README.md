# Release: new temporary ID pass layout and principal's signature

Spec: `docs/superpowers/specs/2026-12-10-temp-pass-new-layout-design.md`. Status: **published 2026-12-10 (19:36–19:38 UTC)**; see `docs/audits/deployments/2026-12-11-temp-pass-new-layout/`.

Production differs from `master`. Start from the newest record under `docs/audits/deployments/` (when this was
written, `2026-12-10-adviser-pass-printing`), and follow the detailed steps and traps in
`docs/releases/2026-12-10-adviser-pass-printing/README.md`. The user runs every publish step.

| Part | Expected before this release |
|---|---|
| SIMS hosting | `d357c3fd6c200c45`, 71 files; tree in the `adviser-pass-printing` kit, `sims/tree/sims` |
| Parent hosting | `1f2b6fa6ecfd5b29`, 70 files |
| Functions | 99; `getapprovedtemppassesfn-00001-dux` |
| Firestore rules | `f001ddda` |

Stop if production shows anything else, and find the newer release first.

## Before

- [ ] The user approved the sample sheet, and the principal agreed to the signature being used.
- [ ] The branch is merged; release from `master`, not from the branch.
- [ ] The live rules still have no rule matching `settings/principal_signature` (only `settings/app` and
      `settings/parent_portal`, and no `{document=**}`). Stop if they do: the signature would be readable.

## 1. Functions, by name only

- [ ] Prepare the backend tree as in the earlier checklist. It must contain `shared/principalSignature.js`,
      `shared/tempPassCard.js` and `functions/src/handlers/principalSignature.js`. `shared/passFont` is not needed.
- [ ] Run its unit and emulator suites. Compare the live source of `getApprovedTempPassesFn` with the tree; stop
      if more than this feature differs.
- [ ] Deploy `savePrincipalSignatureFn`, `removePrincipalSignatureFn`, `getPrincipalSignatureFn` (new) and
      `getApprovedTempPassesFn` (changed). Answer **N** to any question about deleting functions.
- [ ] All four are `ACTIVE`, and there are 102 functions.
- [ ] `functions/shared` in the backend tree came from `scripts/syncShared.mjs` and has no `passFont/` folder.
- [ ] Smoke check before the Parent release: an administrator opens SIMS Settings and sees "No signature uploaded", not "Could not load the signature".

## 2. SIMS

- [ ] Copy the live tree; build it unchanged and confirm it matches production. Then port only this feature's
      `src/` and `shared/` files, with `shared/passFont/` whole. Hand-port a file whose live copy differs.
- [ ] Run `npm test`, build, and check: the reCAPTCHA site key is in exactly one script, no local addresses, the
      three `.woff2` files are present, and only the ID Cards, Settings and shared pass chunks changed.
- [ ] Publish with the kit's config and `.firebaserc`, then byte-check every file.

## 3. Parent App

- [ ] `npm run deploy:parent` from merged `master`, with `PARENT_ENV_DIR` in a worktree. Initial load under
      260 KB. Byte-check every file.

## 4. Signature

- [ ] An administrator opens SIMS Settings, checks the principal's name and title, uploads the signature, checks
      the preview and saves. Until then passes print with a space to sign by hand.

## After

- [ ] Prepare one pass in SIMS and one approved pass in the Parent App: same card, with the signature.
- [ ] Print at 100%: 79.3 × 134.8 mm. Scan both at the gate, and one pass printed in the old layout. Do a real gate scan of a new-layout pass: the offline decoder could not read the full-size card picture in the pre-release check.
- [ ] Follow AGENTS.md for the Parent publish: PR #74's UI preserved, a fresh `npm run deploy:parent` build from merged `master`, and a deployment record under `docs/audits/deployments/`.
- [ ] A learner without a photo shows "Attach photo", "1.5 × 1.5 in".
- [ ] Save the PDF on a phone and on a computer.
- [ ] Record the release under `docs/audits/deployments/`. Never include the signature or a real pass.

## Rollback

Parent, then SIMS, through Hosting release history; then `getApprovedTempPassesFn` to its earlier Cloud Run
revision. The new functions can stay unused. QR codes do not change, so passes in either layout keep working.
To stop printing the signature only, press **Remove** in Settings.
