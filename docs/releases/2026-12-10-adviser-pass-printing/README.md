# Release checklist — advisers print approved temporary passes

Status: **nothing here has been deployed.** The code is on branch `claude/adviser-pass-printing`
(commits `1aa61d6`, `b9f1b0e`, `308acd3`, `2728fb5`, plus `cc119aa` for the shared card), not yet merged
into `master`.
Design: `docs/superpowers/specs/2026-12-10-adviser-pass-printing-design.md`.
Plan: `docs/superpowers/plans/2026-12-10-adviser-pass-printing.md`.

Base everything on **production, not `master`**. The newest records under `docs/audits/deployments/` at
the time of writing are the ones below; check for newer releases (including ones without a record)
before each step. No rules, indexes or kiosk change: the feature's diff (the merge commit against its first parent,
`git diff --stat <merge>^1 <merge>`, or `c25d62a..103ddf7` on the branch) touches only `functions/`,
`shared/`, `src/` and `parent/`, the
`temp_pass_requests` collection stays closed to clients, and the existing indexes cover the Approved list.

## Live bases (from the records; confirm each in production first)

| What | Value | Record |
|---|---|---|
| SIMS hosting | version `5791629c536d0066`, release `1796605624684000` (2026-12-07T01:07Z), main `assets/index-RpNoCjo9.js`, 71 files | `2026-12-07-sims-kiosk-devices-alphabetical` |
| SIMS release tree | `.claude/worktrees/kiosk-devices-alphabetical-75b5ad/.superpowers/releases/kiosk-sort/sims/tree/sims/` (git-ignored; inside that worktree, not the repository root); copy its kit's `.firebaserc` along | same record, "Next SIMS release" |
| Parent hosting | version `57755c2de5b0761b` (2026-12-05 14:04 UTC), main `assets/index-D9InMaWk.js`, 68 files. No later record changes the Parent App. | `2026-12-05-qr-queued-print-notices` |
| Function count | 97 | `2026-12-07-saved-batch-history` ("97 stay 97"), `2026-12-07-requested-by-name` |
| Firestore rules / indexes | unchanged by this release | |
| `requestTempPassesFn` | `requesttemppassesfn-00002-kud` | `2026-11-28-temp-pass-request-switch` |
| `getTempPassRequestsFn` | `gettemppassrequestsfn-00002-bac` | same |
| `listTempPassRequestsFn` | `listtemppassrequestsfn-00001-mij` | `2026-11-28-temp-pass-request-switch/live-state.json` |
| `fulfilTempPassRequestsFn` | `fulfiltemppassrequestsfn-00001-zir` | same |
| `markTempPassRequestsPrintedFn` | `marktemppassrequestsprintedfn-00001-suf` | same |
| `declineTempPassRequestFn` | `declinetemppassrequestfn-00001-tic` | same |
| `approveTempPassRequestsFn`, `getApprovedTempPassesFn` | new; do not exist yet | |

No record after 2026-11-28 changes any of the six. `2026-12-07-saved-batch-history/live-state-after.json`
re-lists all six at the revisions above (`requesttemppassesfn-00002-kud`, `gettemppassrequestsfn-00002-bac`,
and the `-00001-` revisions of the other four); it is the source of the table's revisions.
**Still read the six revisions, the SIMS and Parent hosting versions and the function count from production
first** (a read-only check, adapted from the `check-live.cjs` files in the records), and write them
down below the table before step 1. If any differs, find the newer release and re-base.

Where the live function source is: the newest functions tree on disk is
`.claude/worktrees/save-batch-audit-logs-5e7302/.superpowers/releases/requested-by-name/functions/backend`
(the `2026-12-07-requested-by-name` record says it was built from the saved-batch-history tree and does
not name the folder). It carries the live source of the other 96 functions.

## Before release

- [ ] Set the principal's name and title in SIMS Settings (Principal's name, Principal's title). Approving
      is refused as a whole until both are set, and both are printed on the pass.
- [ ] Tell administrators and Grade Level Coordinators that they approve adviser printing under ID Cards →
      Requests (the new **Adviser will print** requests, filter **Waiting**, button **Approve (n)**).
      Logistic Operators see these requests but cannot approve, decline or print them.

## Order

> Functions first, then SIMS, then Parent App, so advisers cannot ask to print before someone can
> approve. Do not deploy the Parent App before steps 1 and 2 are done: the older `requestTempPassesFn`
> has no `method` handling, so a request meant for self-printing could not be approved or printed by the
> adviser, and SIMS would not show it as waiting for approval.

Below, `<new>` is a new release folder, `.superpowers/releases/<name>`, in a clean checkout of the
merged `master` that contains this feature. Run commands from that checkout's root; it needs the root
`node_modules` (for `firebase-tools` and `vite`). Merge the branch first; do not release from the branch.

### 1. Functions, by name only (never bare `--only functions`)

Eight names: `approveTempPassRequestsFn` and `getApprovedTempPassesFn` (new); `requestTempPassesFn`,
`getTempPassRequestsFn`, `listTempPassRequestsFn`, `fulfilTempPassRequestsFn`,
`markTempPassRequestsPrintedFn` and `declineTempPassRequestFn` (changed). Do **not** include
`onScanEventCreated`: its live copy carries a hand-applied pass check and nothing here changes it.

- [ ] Note the checkout's revision, then prepare the backend tree (it copies that checkout's
      `functions/` and `shared/`; the output folder must not exist yet):
      `node docs/releases/2026-10-18-school-family/prepareBackend.mjs <new>/functions/backend`
- [ ] Copy `functions/apply-pass-check.mjs` and `functions/firebase.json` from the 2026-11-28 kit
      (`.claude/worktrees/temp-student-id-pass-97a900/.superpowers/releases/temp-pass-requests/`) into
      `<new>/functions/`, beside `backend/`. Run that copy (needed for the scan tests):
      `node <new>/functions/apply-pass-check.mjs`. It patches the tree beside itself, so the kit's own
      script aborts on the kit's already patched tree.
- [ ] Create the `node_modules` junction, which the preparer does not (PowerShell):
      `New-Item -ItemType Junction -Path "<new>\functions\backend\functions\node_modules" -Target "<main checkout>\functions\node_modules"`.
      Remove it with `.Delete()` before deleting any folder around it.
- [ ] Check the prepared tree has what the new handlers import:
      `<new>/functions/backend/shared/tempPassCard.js` and `shared/sf2/names.js` exist, and
      `shared/tempPass.js` exports `canApprovePasses`.
- [ ] In `<new>/functions/backend/functions`, run the unit suite (`npm test`) and the emulator suite
      (`npm run test:emulator` under the `auth` and `firestore` emulators, project `demo-bnhs`). Known
      slow test: `sectionEditing.test.js` "two coordinators move sections concurrently" can exceed its
      5 s limit; if it is the only failure, re-run that file with `--testTimeout=60000`.
- [ ] Compare the live source of the six existing functions with the prepared tree; stop if the
      difference is more than this feature. (The 2026-12-07 `requested-by-name` record found extra
      rate-limit entries in `callable.js`, the `logistic` role in `shared/staffRoles.js` and the photo
      field in `lib/format.js` already live in other functions; expect those, not more.) The new
      `tempPassOpen` rate limit in `callable.js` is part of this release.
- [ ] Write down the six current revisions for rollback (from the read-only production check above).
- [ ] Read-only pre-check, modelled on the records' `check-live.cjs` (adapt a copy as
      `<new>/check-live.cjs`; it loads `firebase-tools` from three levels up): the six functions are
      at the written revisions, the two new ones are absent, and the function count is 97.
- [ ] In the deploy shell set `NODE_OPTIONS=--dns-result-order=ipv4first` and
      `FUNCTIONS_DISCOVERY_TIMEOUT=120`.
- [ ] Create a temporary `.env` in `<new>/functions/backend/functions` containing
      `PORTAL_URL=https://bnhs-parent.web.app` (ASCII). Remove it afterwards, even if the deploy fails.
- [ ] Deploy. Never drop `--config`: without it the root `functions/` source is deployed.
      `npx firebase deploy --config <new>/functions/firebase.json --project bnhs-sims --only functions:approveTempPassRequestsFn,functions:getApprovedTempPassesFn,functions:requestTempPassesFn,functions:getTempPassRequestsFn,functions:listTempPassRequestsFn,functions:fulfilTempPassRequestsFn,functions:markTempPassRequestsPrintedFn,functions:declineTempPassRequestFn`
      Answer **N** to any question about deleting functions.
- [ ] Read-only post-check: all eight are `ACTIVE`, the six changed ones on new revisions, and the
      function count is 99 (97 plus the two new ones).

### 2. SIMS

- [ ] Note the live SIMS hosting version first (see the table: `5791629c536d0066`); stop if it differs
      and find the newer release.
- [ ] Never publish a root build. Copy the live release tree and its kit files (see the table: the
      `kiosk-sort` kit's `sims/`, including `.firebaserc`, `verify-hosting.mjs`, `check-bundle.mjs` and
      the hosting config) to `<new>/sims/`, leaving out `node_modules`, `dist`, `dist-new` and
      `dist-tree`, so old output cannot be published and still pass the byte check. Create the
      `tree/sims/node_modules` junction to the main checkout's `node_modules` (`npm test` fails without
      it; remove it with `.Delete()` before deleting any folder, as the kiosk record does). Build the
      unchanged tree first into its own folder (`npx vite build --outDir dist-base`), confirm it is
      byte-identical to live (71/71; the earlier releases did), and keep it as the baseline the
      build-diff step compares `dist-new` against.
- [ ] Port these files from the merged `master` onto the copy (the feature's diff as above; only these
      `src/` and `shared/` files). Copy a file only if the tree's copy equals the source it was ported from (compare with
      the master revision named in the kiosk-sort and 2026-12-05/07 records); wherever the live tree's
      copy differs, **hand-port** the change instead of overwriting:
      - `shared/tempPassCard.js` (new), `shared/tempPassCard.test.js` (new)
      - `shared/tempPass.js`, `shared/tempPass.test.js`
      - `shared/tempPassRequests.js`, `shared/tempPassRequests.test.js`
      - `src/components/TempPassPrintable.jsx`, `src/components/TempPassPrintable.test.js`
      - `src/components/__snapshots__/TempPassPrintable.test.js.snap` (new)
      - `src/data/tempPasses.js`, `src/data/tempPasses.test.js`
      - `src/lib/tempPass.js`, `src/lib/tempPass.test.js`
      - `src/pages/idCards/ApprovePasses.jsx` (new), `src/pages/idCards/ApprovePasses.test.js` (new)
      - `src/pages/idCards/PassRequestsTab.jsx`, `src/pages/idCards/PassRequestsTab.test.js`
      - `src/pages/idCards/TempPassesTab.jsx`, `src/pages/idCards/TempPassesTab.test.js`
      - `src/pages/idCards/usePassPrinting.js`
      The `shared/` files are the same files the functions tree gets from step 1.
- [ ] In `<new>/sims/tree/sims`, run `npm test` (the snapshot file must be present, or the card test
      writes a new one), then build to a fresh folder (`npx vite build --outDir dist-new`; the tree has
      no `.env`: give the build the `VITE_FIREBASE_*` values, which it needs, and
      `VITE_RECAPTCHA_SITE_KEY`, which it does not stop without). Never print them.
- [ ] Check the bundle (`check-bundle.mjs` from the kit): the reCAPTCHA site key is in exactly one script
      and there are no emulator or local addresses. Make a hash-normalised diff against the live build
      (`build-diff.mjs`) and confirm only the expected chunks changed (the ID Cards pages, the printable
      pass card and the shared pass chunks).
- [ ] Hosting config: copy the kit's hosting config into `<new>/sims/` with its `.firebaserc` beside it
      (the CLI reads `.firebaserc` from the folder that holds `--config`; the 2026-12-07 kiosk release
      failed once for lacking it). It serves `tree/sims/dist-new` as target `sims`. Keep
      `Permissions-Policy: camera=(self)`.
- [ ] Publish. Never drop `--config`: without it the root `dist` is served.
      `npx firebase deploy --config <new>/sims/<hosting config> --project bnhs-sims --only hosting:sims`
- [ ] Byte-check the live site against the build with the kit's `verify-hosting.mjs`:
      `node <new>/sims/verify-hosting.mjs <new>/sims/tree/sims/dist-new https://bnhs-sims.web.app --json <new>/sims-live-verification.json`

### 3. Parent App

- [ ] Only after steps 1 and 2. Note the live Parent hosting version first (see the table:
      `57755c2de5b0761b`); stop if it differs.
- [ ] From the merged `master` (fetch `origin/master`; never reuse an old `parent/dist`):
      `npm run deploy:parent`. Its predeploy hook checks the source revision (it must include PR #74,
      `e311ee95cbfa095984721e417f0428b42953a44e`) and builds a fresh bundle; in a worktree set
      `PARENT_ENV_DIR` to the directory holding the production Parent `.env`. Do not print or commit it.
      Check the build report: initial load stays under 260 KB gz (measured 222.0 KB without production settings). The
      canvas, PDF writer and logo ship in the lazy, preloaded `PassRequestSheet` chunk; only `qrcode`
      waits for Make pages.
- [ ] Byte-check the live HTML and every asset against the new build, and record the source revision and
      result under `docs/audits/deployments/` (`AGENTS.md`). A Parent-only deploy touches only
      `hosting:parent`.

## Rollback

- Parent first, then SIMS: Firebase console > Hosting > Release history > the version noted before each
  step (Parent `57755c2de5b0761b`, SIMS `5791629c536d0066`, unless production showed otherwise).
- Functions: Google Cloud console > Cloud Run > each of the six changed functions > Revisions > send
  traffic back to the revision written down in step 1. The two new functions can stay unused.
  While the old functions are live, waiting `self` requests are treated as ordinary office requests,
  which the office can then prepare and print.
- Approved requests stay in the data. The older functions do not know `approved`, so they ignore these
  requests, and the passes already issued keep working at the gate (the kiosk checks the code in
  `temp_passes`, not the request). Printed PDFs keep working until the pass is replaced or revoked.

## After release

Use two real learners with no official card: one with a photo and one without. Use test learners where
possible; do not print real learner data to share.

- [ ] As an adviser (Parent App), ask for the two learners and choose **I'll print it myself**. Send waits
      until a choice is made.
- [ ] As a Grade Level Coordinator of that grade (or an administrator), open ID Cards → Requests, filter
      Waiting, tick the requests under **Approve (n)** and approve them.
- [ ] The adviser's inbox shows "Temporary pass approved" and the Class tab opens.
- [ ] **Ready to print** lists both passes. Make pages, then **Save PDF** and **Print**, from a phone and
      from a computer.
- [ ] On a low-end phone, make pages and save the PDF for 40 passes (10 pages): phone memory with 40
      passes has not been tested.
- [ ] Measure the printed pass: 85 × 134.8 mm, and the photo area 1 × 1 inch. The learner without a photo
      shows the dashed "Attach 1×1 photo" frame.
- [ ] Scan both passes at the gate.
- [ ] Approve a **Lost** request for a learner who already has an active pass (the SIMS confirmation
      appears first), then confirm the old pass is refused at the gate and the new one works.
- [ ] As a Logistic Operator, confirm the self-print request shows "Needs approval" and has no approve,
      decline or print control.
- [ ] Press **Disable requests** (ID Cards → Requests): approved passes can still be printed and waiting
      requests approved or declined. Press **Enable requests** again.
- [ ] Confirm an office request ("Print it at the office") still works from request to printed.
- [ ] Record the release under `docs/audits/deployments/` (source revision, versions and revisions
      before and after, the byte-check results, and what was not verified).

## Known limitations

- A saved PDF can be printed or shared again at any time; revoking or replacing the pass stops every copy
  at the gate.
- Only administrators can revoke a pass. A Grade Level Coordinator who approved one by mistake asks an
  administrator.
- Some phone browsers add their own print margins; the PDF is the dependable way to get the exact size.
- The app cannot know whether paper came out, so a self-print request never becomes "printed".
- Printing without approval, approval from the Parent App, approval by Logistic Operators or Academic
  Coordinators, other paper sizes and changes to the card design are out of scope.
