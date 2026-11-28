# Release checklist — switch for adviser temporary pass requests

Status: **nothing here has been deployed.**
Design: `docs/superpowers/specs/2026-11-28-temp-pass-request-switch-design.md`.

Base everything on **production, not `master`**: see
`docs/audits/deployments/2026-11-28-temp-pass-requests/`. Check for newer releases (including ones
without a record) before each step. No rules, indexes or kiosk change.

## Order

> No Parent App deploy from `master` is needed before step 1: an older function simply never reports
> "closed". Publish SIMS last, so the button never appears before the server obeys it.

### 1. Functions, by name only (never bare `--only functions`)

- [ ] Prepare the backend tree as in the 2026-11-28 record (school-family preparer). Its `shared/`
      must contain `tempPassRequests.js`.
- [ ] Compare the live source of both functions with the prepared tree; stop if the difference is
      more than this feature.
- [ ] `requestTempPassesFn`, `getTempPassRequestsFn`.

### 2. Parent App

- [ ] `npm run deploy:parent` from merged `master` only; byte-check and record (`AGENTS.md`).

### 3. SIMS

- [ ] Never publish a root build. Port onto the live release tree
      (`.superpowers/releases/temp-pass-requests/sims/tree`, described by that record's
      `port-sims.mjs`): `src/data/settings.js`, `src/pages/idCards/RequestSwitch.jsx` (new),
      `src/pages/idCards/PassRequestsTab.jsx`, `shared/tempPassRequests.js` and their tests. Copy a
      file only if the tree's copy equals the release source it came from; otherwise hand-port.
- [ ] The SIMS hosting config needs its `.firebaserc` beside it (target `sims`), or the deploy stops.
- [ ] Keep `Permissions-Policy: camera=(self)`; check the bundle has the reCAPTCHA site key and no
      emulator addresses.

## After release

- [ ] As an administrator, open ID Cards → Requests: it shows **Adviser requests: On**.
- [ ] Sign in as the Logistic Operator: the status shows, with no button.
- [ ] Press **Disable requests**. As an adviser, open "Request temporary pass": the closed message
      shows and **Sent requests** still lists earlier ones.
- [ ] Print or decline one waiting request while off.
- [ ] Press **Enable requests** and file one request.
- [ ] Record the release under `docs/audits/deployments/`.

## Known limitations

- An adviser's open screen changes to the closed view when it next refreshes (on returning to the
  app, or after pressing Send).
- A call filing several learners stops where it is when the switch turns off; those already filed stay.
- SIMS keeps no record of who switched it.
