# Switch for adviser temporary pass requests — Design

Date: 2026-11-28
Status: Design approved in brainstorming 2026-11-28; written spec awaiting review. Not implemented.
Builds on: [2026-11-27-temp-pass-requests-design.md](2026-11-27-temp-pass-requests-design.md) (live since 2026-11-28).

## Goal

An administrator can stop and restart temporary pass requests from class advisers, from SIMS.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Who switches | Administrators only. |
| 2 | Where | SIMS, ID Cards → Requests tab. Grade Level Coordinators and Logistic Operators see the status without a button. |
| 3 | Starting state | On. A missing setting means on, so releasing the feature changes nothing until an administrator clicks. |
| 4 | What "off" stops | Only new requests from advisers. Waiting requests can still be prepared, printed, marked printed, declined or withdrawn. Printing from the Temporary passes tab is unaffected. |
| 5 | Parent App while off | "Request temporary pass" stays. The choosing view shows "Temporary pass requests are closed for now." instead of the learner list and Send. Sent requests and Withdraw keep working. |
| 6 | Mechanism | A `settings/app` field written directly by SIMS and enforced by the request function. No new function, rule or index. |

## Data

`settings/app.passRequestsEnabled`: boolean. Only `false` means off.

`shared/tempPassRequests.js` holds the one definition used by Functions, SIMS and the Parent App:

- `passRequestsOpen(settings)`: `settings?.passRequestsEnabled !== false`.
- `PASS_REQUESTS_CLOSED`: `'Temporary pass requests are closed for now.'`

The existing live rules already let administrators write `settings/app` and let all staff read it.
`updateSettings` (Settings page) merges only its own fields, so it leaves the switch alone.

## Functions (`functions/src/handlers/tempPassRequests.js`)

- `requestTempPasses`: after the adviser check and before the rate limit, refuse with
  `failed-precondition` and `PASS_REQUESTS_CLOSED` when off, so refused attempts do not use up the
  hourly budget. Each filing transaction also reads `settings/app` and refuses the same way, so a
  switch made while a call is running stops the remaining learners. Requests that call had already
  saved stay, as they do when the 40-request limit is reached partway.
- `getTempPassRequests`: also returns `requestsOpen: boolean`.
- The other request callables are unchanged.

## SIMS

- Requests tab: a line "Adviser requests: On" or "Adviser requests: Off", with one sentence saying
  what off means ("Advisers cannot send new requests. Waiting requests can still be printed.").
- Administrators also get **Disable requests** or **Enable requests**, worded as on the advisory
  section requests switch. No confirmation step.
- `src/data/settings.js`: `setPassRequestsEnabled(enabled)`, a merge write of that one field.
- The status and button appear only after `settings/app` has loaded. While saving, the button is
  disabled. If saving fails, an error shows and the status is unchanged.

## Parent App

- The request screen treats `requestsOpen === false` as closed and a missing value as open (so it
  works against the older function).
- Closed: the choosing view shows the closed message in place of the learner list, note and Send.
  The Sent view is unchanged.
- Switched off while the screen is open: Send shows the closed message from the server, nothing new
  is filed, and the list refreshes into the closed view.
- Copy lives in `parent/src/strings.js`; the theme choice stays only in Settings > Appearance.

## Testing

- Functions (emulator): off refuses a request and creates nothing, without using the rate limit;
  missing and `true` allow it; `getTempPassRequests` reports `requestsOpen`; withdraw, fulfil,
  mark printed and decline still work while off.
- SIMS: the status shows for all three printer roles; only administrators get the button; the button
  writes the opposite value.
- Parent: closed view shows the message and no Send; Sent view and Withdraw still work; a missing
  `requestsOpen` behaves as open.

## Release

Base on production, not `master` (bases: `docs/audits/deployments/2026-11-28-temp-pass-requests/`).

1. `requestTempPassesFn` and `getTempPassRequestsFn`, by name.
2. Parent App.
3. SIMS, ported onto the live release tree.

This order means the SIMS button never appears before the server obeys it. No rules or index changes.
The kiosk is unaffected.

## Out of scope

Per-grade or per-section switches, a schedule for turning requests on or off, a record of who switched
it, notices to advisers when the switch changes, and any change to printing.
