# Release checklist — switch for adviser temporary pass requests

Status: **published 2026-11-28**; see `docs/audits/deployments/2026-11-28-temp-pass-request-switch/`.
Design: `docs/superpowers/specs/2026-11-28-temp-pass-request-switch-design.md`.

Base everything on **production, not `master`**: see
`docs/audits/deployments/2026-11-28-temp-pass-requests/` (the "2026-11-28 record"; it is in pull
request #110, not yet merged into `master`, on branch `claude/temp-pass-requests-record`). Check for
newer releases (including ones without a record) before each step. No rules, indexes or kiosk change.

The prepared kit of that release (the "kit", `<kit>` in commands) is local and git-ignored, at
`.claude/worktrees/temp-student-id-pass-97a900/.superpowers/releases/temp-pass-requests/`
(path from the repository root).

## Order

> No Parent App deploy from `master` is needed before step 1: an older function simply never reports
> "closed". Publish SIMS last, so the button never appears before the server obeys it.

Below, `<new>` is a new release folder, `.superpowers/releases/<name>`, in a clean checkout of the
merged `master` that contains this feature. Run commands from that checkout's root; it needs the
root `node_modules` (for `firebase-tools` and `vite`).

### 1. Functions, by name only (never bare `--only functions`)

- [ ] Note the checkout's revision, then prepare the backend tree (it copies that checkout's
      `functions/` and `shared/`; the output folder must not exist yet, and without the argument it is
      `.superpowers/releases/school-family/backend`):
      `node docs/releases/2026-10-18-school-family/prepareBackend.mjs <new>/functions/backend`
- [ ] Copy the kit's `functions/apply-pass-check.mjs` and `functions/firebase.json` into
      `<new>/functions/`, beside `backend/`. Run that copy (needed for the scan tests):
      `node <new>/functions/apply-pass-check.mjs`. It patches the tree beside itself, so the kit's own
      script aborts on the kit's already patched tree.
- [ ] Create the `node_modules` junction, which the preparer does not (PowerShell):
      `New-Item -ItemType Junction -Path "<new>\functions\backend\functions\node_modules" -Target "<main checkout>\functions\node_modules"`.
      Remove it with `.Delete()` before deleting any folder around it.
- [ ] Check that `<new>/functions/backend/shared/tempPassRequests.js` exports `passRequestsOpen` (the
      file itself was already there at `191e348`, the last release).
- [ ] In `<new>/functions/backend/functions`, run the unit suite (`npm test`) and the emulator suite
      (`npm run test:emulator` under the `auth` and `firestore` emulators, project `demo-bnhs`).
- [ ] Compare the live source of both functions with the prepared tree; stop if the difference is
      more than this feature.
- [ ] Write down the current revisions for rollback. The 2026-11-28 record has
      `requesttemppassesfn-00001-qen` and `gettemppassrequestsfn-00001-leg`, with 88 functions live.
- [ ] Read-only pre-check, modelled on the record's `check-live.cjs` (adapt a copy as
      `<new>/check-live.cjs`; it loads `firebase-tools` from three levels up): both functions are at
      the written revisions and the function count is as expected.
- [ ] In the deploy shell set `NODE_OPTIONS=--dns-result-order=ipv4first` and
      `FUNCTIONS_DISCOVERY_TIMEOUT=120`.
- [ ] Create a temporary `.env` in `<new>/functions/backend/functions` containing
      `PORTAL_URL=https://bnhs-parent.web.app` (ASCII). Remove it afterwards, even if the deploy fails.
- [ ] Deploy. Never drop `--config`: without it the root `functions/` source is deployed.
      `npx firebase deploy --config <new>/functions/firebase.json --project bnhs-sims --only functions:requestTempPassesFn,functions:getTempPassRequestsFn`
      Answer **N** to any question about deleting functions.
- [ ] Read-only post-check: both are `ACTIVE` on new revisions and the function count is unchanged.

### 2. Parent App

- [ ] Note the live Parent hosting version first (2026-11-28 record: `7d96a7a961a7678d`).
- [ ] `npm run deploy:parent` from merged `master` only; byte-check and record (`AGENTS.md`).

### 3. SIMS

- [ ] Note the live SIMS hosting version first (2026-11-28 record: `bd77dc983b08d1e8`); stop if it
      differs and find the newer release.
- [ ] Never publish a root build. The live tree is
      `.claude/worktrees/temp-student-id-pass-97a900/.superpowers/releases/temp-pass-requests/sims/tree/sims/`
      (inside that worktree, not at the repository root). Copy the kit's `sims/tree/`, with its
      `.firebaserc`, to `<new>/sims/tree/`, leaving out `node_modules`, `dist` and `dist-tree`, so
      old output cannot be published and still pass the byte check.
- [ ] Port onto the copy, as the record's `port-sims.mjs` did with its base: `src/data/settings.js`,
      `src/pages/idCards/RequestSwitch.jsx` (new), `src/pages/idCards/PassRequestsTab.jsx`,
      `shared/tempPassRequests.js` and their tests. Copy a file only if the tree's copy equals the
      release source it came from; otherwise hand-port.
- [ ] In `<new>/sims/tree/sims`, run `npm test`, then `npx vite build --outDir dist-tree`
      (`npm run build` writes `dist/`). The tree has no `.env`: give the build the `VITE_FIREBASE_*`
      values (it stops without them) and `VITE_RECAPTCHA_SITE_KEY` (it does not stop without it).
      Never print them.
- [ ] Check the bundle has the reCAPTCHA site key and no emulator addresses.
- [ ] Copy the kit's `sims/firebase.json` and `sims/.firebaserc` into `<new>/sims/`. The first serves
      `tree/sims/dist-tree` as target `sims`; the second, beside it, defines that target. Keep
      `Permissions-Policy: camera=(self)`.
- [ ] Publish. Never drop `--config`: without it the root `dist` is served.
      `npx firebase deploy --config <new>/sims/firebase.json --project bnhs-sims --only hosting:sims`
- [ ] Byte-check the live site against the build with the kit's `verify-hosting.mjs`:
      `node <kit>/verify-hosting.mjs <new>/sims/tree/sims/dist-tree https://bnhs-sims.web.app --json <new>/sims-live-verification.json`

## Rollback

- SIMS or Parent: Firebase console > Hosting > Release history > the version noted before the step.
  Rolling SIMS back removes the button, so press **Enable requests** first if requests are off.
- Functions: Google Cloud console > Cloud Run > the function > Revisions > send traffic back to the
  revision written down in step 1, for each of the two.
- The `passRequestsEnabled` setting can be left as it is, or set back to on. The previous functions
  do not check it.

## After release

- [ ] As an administrator, open ID Cards → Requests: it shows **Adviser requests: On**.
- [ ] Sign in as the Logistic Operator (or a Grade Level Coordinator): the status shows, with no
      button.
- [ ] Press **Disable requests**. As an adviser, open "Request temporary pass": the closed message
      shows and **Sent requests** still lists earlier ones.
- [ ] Print or decline one waiting request while off.
- [ ] Press **Enable requests** and file one request.
- [ ] Record the release under `docs/audits/deployments/`.

## Known limitations

- An adviser's open screen changes to the closed view when it next refreshes: on returning to
  the app, or after pressing Send or Withdraw (it refreshes after every attempt). After a Withdraw
  the closed view is seen on going back to the learner list.
- When requests are switched back on, an open closed view has no Send button. It changes when the
  adviser returns to the app, closes and reopens the screen, or withdraws a waiting request.
  Switching between the two views alone does not refresh it.
- If requests are switched back on while the screen is still open after a refused send, the old
  "closed" message can remain beside Send until the next send or view switch.
- A call filing several learners stops where it is when the switch turns off; those already filed stay.
- SIMS keeps no record of who switched it.
