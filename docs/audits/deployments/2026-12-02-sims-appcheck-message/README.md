# Production deployment: clearer App Check sign-in message (SIMS hosting only)

On December 2, 2026 SIMS hosting (`hosting:sims`) was published with the new App Check sign-in message from PR #113 (`3375cf3`). The user ran the publish from their own PowerShell. Nothing else was changed: no functions, rules, indexes, Parent App or kiosk.

## Why

A staff member saw "This browser didn't pass the site's security check" at sign-in. The live bundle already had the reCAPTCHA site key (so it was not the 21 October missing-key outage), and sign-in worked in a private Edge window: an extension or Brave Shields was blocking reCAPTCHA. The message now says so:

> Sign-in was blocked because this browser couldn't complete Google's reCAPTCHA security check, so your password wasn't checked. An ad-blocker, privacy extension, Brave Shields or a network filter is likely blocking google.com/recaptcha. Pause it for this site, or try a private window in Chrome or Edge.

## What was published

- Base: the live 2026-11-28 request switch tree, Hosting version `b6a175064d7c1eb5`, main script `index-BWz4tb0U.js`, 71 files. Live matched its recorded build 71/71 before preparing.
- Overlay: `src/lib/authErrors.js` and `src/lib/authErrors.test.js` from master (identical to the tree's files before PR #113, so copied unchanged, CRLF kept). Only those two files differ from the base tree.
- Built with the main checkout's `.env` loaded for the build process only. 71 files, main script `/assets/index-BPb68Yba.js`.
- Gates before publishing: tree tests 98 files / 1074 passed; the 40-character `6L...` key is in `assets/ui-*.js`; no emulator or local addresses; old message absent, new message present in the main script. Hash-normalised diff against the base build (`diff-dist.mjs`): 69 identical, 1 different, the main `index` chunk (111 B span became 286 B). `firebase deploy --dry-run` resolved the target.
- Publish: `publish.ps1` re-checked that live was still the base, then `firebase deploy --config sims/firebase.json --project bnhs-sims --only hosting:sims`.

## Verification (after publishing)

- All 71 files served by https://bnhs-sims.web.app match the build by SHA-256 (`sims-live-verification.json`, checked 2026-12-02 00:42 UTC; rechecked afterwards, still 71/71).
- Live `index.html` references `/assets/index-BPb68Yba.js` (`Last-Modified` 00:42:07 UTC), which contains the new message; the site key is still in the live `ui` chunk.
- **Not checked:** the message on a real sign-in screen with reCAPTCHA blocked.

## Rollback

Firebase console > Hosting > Release history > version `b6a175064d7c1eb5` (main `index-BWz4tb0U.js`). The previous text is only wording, so rolling back is not expected.

## Notes for later SIMS releases

The live SIMS tree is now `.superpowers/releases/appcheck-message/sims/tree/sims` in worktree `why-is-this-f49dc8` (git-ignored). Start from it, and check the live main script is `index-BPb68Yba.js` first.
