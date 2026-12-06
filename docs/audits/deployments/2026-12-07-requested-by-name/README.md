# requestedByName release (the part of PR 128 left out on 2026-12-07), 2026-12-07 (Manila)

Published from this machine by Claude after the user asked to "Release the requestedByName change". Release time in UTC:
2026-12-06 22:5x. Functions only; rules, indexes, SIMS hosting and the Parent App are unchanged.

## What shipped

| Function | Before | After |
|---|---|---|
| `resolveLearnerRequestFn` | `resolvelearnerrequestfn-00002-hax` (deployed 2026-10-30) | `resolvelearnerrequestfn-00003-her` |

All 97 functions stay 97. Deployed by name with `firebase deploy --only functions:resolveLearnerRequestFn`.

Effect: when an adviser's new-learner request is approved, the `id_card_approved/{studentId}` entry now carries
`requestedByName` (`approvedCardEntry` in `functions/src/lib/approvedCards.js`). Recently approved > Add to batch copies it into
the batch entry and the history log, so those rows read "asked by …". Entries approved before this release have no
`requestedByName`; their rows leave "asked by" out, as the spec says.

## What it was built from

- Tree = the 2026-12-07 saved-batch-history functions tree (what the other 96 functions run) with `learnerRequests.js`,
  `lib/approvedCards.js`, `lib/approvedCardBackfill.js`, `test/emulator/learnerRequests.test.js`,
  `test/emulator/approvedCardBackfill.test.js` and `scripts/backfillApprovedCards.mjs` taken from `origin/master`
  (`d99e1c7`). The earlier kit tree lacked these files; that is why the 2026-12-07 record said live `learnerRequests.js` had no
  `id_card_approved` write. It does (the live source already wrote the entry, just without `requestedByName`).
- Live source before = the 2026-10-30 build. Against it, `learnerRequests.js` differs by the one `requestedByName` line and
  `approvedCards.js` by the one field. The rest of the function's tree moves to what the other functions already run: extra
  rate-limit entries in `callable.js`, a storage import in `admin.js`, the `logistic` role in `shared/staffRoles.js` and the photo
  field in `lib/format.js`. All additive; none is on a path this function uses except `callable.js`.
- Tests in the release tree: unit 184 passed; emulator `learnerRequests`, `approvedCardBackfill` and `qrReprints` 103 passed.
- After the deploy, the deployed source of the function was fetched and `learnerRequests.js`, `approvedCards.js`, `callable.js`
  and `index.js` are byte-identical to the release tree.

## Rollback

Cloud Run > `resolvelearnerrequestfn` > Revisions > `-00002-hax`. The new field is optional everywhere, so entries written under
`-00003-her` keep working with the old revision.

## Not verified

- A real approval of an Add Learner request in production writing `requestedByName` (the emulator test covers it).
- Nothing was run against production data; no seed or backfill was needed.
