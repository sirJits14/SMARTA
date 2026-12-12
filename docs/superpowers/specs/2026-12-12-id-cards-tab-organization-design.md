# ID Cards page: two groups, tabs by step — Design

Date: 2026-12-12
Status: Design approved in brainstorming 2026-12-12; written spec awaiting review. Not implemented.
Builds on: [2026-12-10-adviser-pass-printing-design.md](2026-12-10-adviser-pass-printing-design.md),
[2026-12-04-qr-reprint-and-adviser-slip-design.md](2026-12-04-qr-reprint-and-adviser-slip-design.md) and
[2026-12-06-saved-batch-history-design.md](2026-12-06-saved-batch-history-design.md) (all live).

## Goal

Make the SIMS ID Cards page easy to work through. Today an administrator sees six tabs in one row (By
section, Saved batch, QR requests, Recently approved, Requests, Temporary passes), and:

- nothing tells the official QR card tabs apart from the temporary pass tabs;
- "Approve" means three things: a QR reprint goes to the Saved batch, a temporary pass becomes printable by
  the adviser, and "Recently approved" lists new learners;
- the Requests › Waiting table mixes office-print and adviser-print rows, with two kinds of tick box and
  two rows of buttons;
- there is no count of waiting QR reprints, so it is hard to see what needs action.

After this change, each group of cards has its own tabs, one per step of the work, each with a count of
what is waiting. Coordinators land on what they approve, logistic operators on what they print.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Layout | Two groups, **Official QR ID** and **Temporary pass**, with tabs by step. No seventh tab. |
| 2 | Who uses what | Coordinators approve, logistic operators print, the administrator runs official QR cards. |
| 3 | Approve scope (passes) | Only adviser-print requests are approved. Office-print requests have no approve step, as today. |
| 4 | Finished requests | Leave the working tabs and go to one **Request history** tab per group. |
| 5 | QR behaviour | Unchanged. Only names, grouping and wording change; new learners are not moved to the batch automatically. |
| 6 | Select all | To approve and Reprint requests both have Select all and one bulk button. |
| 7 | Decline reason in pass history | Not shown. The pass list does not return it, and adding it would need a functions deploy. |
| 8 | Server | No change to rules, functions or the Parent App. SIMS hosting only. |

## Who can do what

Unchanged by this design: the screens follow the permissions the server already enforces.

| | Administrator | Grade Level Coordinator | Logistic Operator |
|---|---|---|---|
| Approve passes the adviser prints (To approve) | All grades | Own grades only | No (tab hidden) |
| Print passes the office prints (To print, Print by section) | All grades | Own grades only | All grades |
| Decline pass requests | All | Own grades only | Office-print only |
| Anything with QR codes: Reprint requests, New learners, Saved batch, QR printing | Yes | No | No |

- Approving passes: `canApprovePasses` in `shared/tempPass.js` (administrators and coordinators); the grades
  come from `passGrades`. A coordinator with no grades assigned sees no ID Cards tabs, as today.
- QR codes: `listQrReprintRequestsFn`, `approveQrReprintFn` and `declineQrReprintFn` are administrator-only
  calls (`adminCall` in `functions/index.js`), so the server refuses anyone else even outside the screens.
- Because of that, SIMS loads the waiting QR reprint list (and its count) **only for administrators**. A
  coordinator's or logistic operator's page never calls it.

## Page structure

| Group | Tabs (in order) | Who sees it |
|---|---|---|
| Official QR ID | Reprint requests · N, New learners · N, Saved batch, Print by section, Request history | Administrators |
| Temporary pass | To approve · N, To print · N, Print by section, Request history | Administrators and Grade Level Coordinators: all four. Logistic Operators: all but To approve. |

- **Group switch.** A segmented control above the tabs, shown only to administrators. Each button carries
  its group's total waiting count: Official QR ID = Reprint requests + New learners; Temporary pass = To
  approve + To print. Users with one group get its tabs with no switch.
- **Counts.** A count shows only when it is above zero. A list cut at 200 shows `200+`. A count that failed
  to load shows nothing, never `0`.
  - Reprint requests: waiting QR reprint requests, including those with Decline suggested.
  - New learners: today's `id_card_approved` count.
  - To approve: waiting pass requests with `method: 'self'`, including Decline suggested.
  - To print: waiting pass requests with `method: 'office'`, including Prepared and Decline suggested.
  - When the waiting pass list is cut at 200, both To approve and To print show `+`.
- **Adviser requests: On/Off.** `RequestSwitch` moves from the Requests card to the top of the Temporary
  pass group, above its tabs, on every tab of the group. Administrators change it; others see the state.
- **Tab keys.** `qr-requests`, `qr-new`, `qr-batch`, `qr-section`, `qr-history`, `pass-approve`,
  `pass-print`, `pass-section`, `pass-history`. Stored under the existing `sims.idCards.tab` key.
- **Old saved tabs.** `section` → `qr-section`, `queue` → `qr-batch`, `qr` → `qr-requests`, `approved` →
  `qr-new`, `temp` → `pass-section`, `requests` → `pass-approve` for approvers, otherwise `pass-print`.
- **Landing tab.** The saved tab when the role can see it. Otherwise the role's default: administrators and
  coordinators → To approve, logistic operators → To print. (Counts arrive after the page opens, so the
  page does not jump to whichever step has work.)
- **Logistic operators** no longer see adviser-print requests at all. Today they see them with "Needs
  approval" and no controls; the server still returns them, and SIMS leaves them out.

## Temporary pass tabs

The waiting list is loaded once in `IDCardsPage` (`useRequestList(listTempPassRequests, 'pending')`) and split by
`method`. It reloads when any pass tab is opened, as today.

**To approve** (administrators, coordinators for their grades)

- Rows: waiting `self` requests only. Columns: tick box, Name, LRN, Section, Reason, Requested by (with the
  request date below), Note, Photo, actions.
- Line above the table: "Advisers print these passes themselves after you approve them."
- Header buttons: **Select all** / **Clear selection** and **Approve (n)**. One kind of tick box.
- The Lost confirmation stays: "The old QR stops working as soon as you approve."
- Results as today: how many were approved, and each learner not approved with the reason.
- A row with a blocker shows **Decline suggested** and the reason; its tick box is disabled; **Decline**
  stays. Every row has Decline.
- Approve is disabled, with the existing message, while the principal's name or title is missing.
- Empty: "No passes waiting for approval" / "Requests from advisers who print their own passes appear
  here."

**To print** (administrators, coordinators, logistic operators)

- Rows: waiting `office` requests only. Same columns as To approve.
- Line above the table: "The office prints these. Mark them as printed once the passes are out."
- Header buttons as today: **Select all printable** → **Prepare and print (n)** → **Print** → **Mark as
  printed** (`usePassPrinting`, `PrintButtons`, `PrintMessages`, `NotPreparedList`, unchanged).
- Prepared, Decline suggested, "Learner record not available here" and Decline behave as today.
- Empty: "No passes to print" / "Requests the office prints appear here."

**Print by section** — today's Temporary passes tab, renamed. The request labels on a row become **In To
approve** (was "Waiting for approval") and **In To print** (was "Requested"), so they say where the
request is handled. Selection rules and Revoke are unchanged.

**Request history**

- Buttons: **Approved: adviser can print**, **Printed**, **Declined**. Loads `listTempPassRequests(status)`.
- Columns: Name, LRN, Section, Reason, Requested by (with date), Note, Status. The Status column repeats the
  chosen status as a badge, so a long list still reads on its own.
- No actions. Empty texts as today's Approved, Printed and Declined filters.

## Official QR ID tabs

**Reprint requests**

- Rows: waiting QR reprint requests. Columns as today's `QrRequestTable`, plus a tick box.
- Line above the table: "Adding a learner to the Saved batch approves the request. Printing the batch
  closes it and tells the adviser."
- Header buttons: **Select all** / **Clear selection** and **Add to Saved batch (n)**. The per-row Approve
  button goes away, so this tab works like To approve; every row keeps **Decline**.
- Rows with a blocker: Decline suggested, the reason, tick box disabled, Decline kept.
- **Bulk add.** The selected requests are approved one at a time with the existing `approveQrReprint`. A
  failure does not stop the rest. Afterwards: "3 added to the Saved batch." (or "1 added…") and one line for
  each learner not added: "Not added: {name} — {server message or 'please try again'}". The list reloads.
- **Approved: needs action.** Below the waiting list, a second table appears only when approved requests
  need action: not in the Saved batch (someone removed them), or Decline suggested. Rows keep **Add to batch
  again** (when not in the batch and not blocked) and **Decline**, as today's Approved filter does. This
  needs `listQrReprintRequests('approved')` on this tab.
- Empty: "No reprint requests waiting" / "QR reprint requests from class advisers appear here."

**New learners** — today's Recently approved, renamed. Line above: "New learners whose add request
was approved. They need their first card." Print now and Move to Saved batch unchanged.

**Saved batch** — unchanged, including its own History view.

**Print by section** — today's By section, renamed. Unchanged.

**Request history**

- Buttons: **Approved: in Saved batch**, **Printed**, **Declined**. Uses `QrRequestTable` read-only, with the
  In saved batch / Not in batch badges on Approved rows and the decline reason on Declined rows.
- Actions for approved rows stay on Reprint requests, not here.

## Files

- **New `src/lib/idCardTabs.js`** (pure): `idCardGroups(me)` — groups and tabs for a profile;
  `legacyTabKey(saved, me)`; `landingTab(saved, me)`; `splitWaiting(requests)` → `{ toApprove, toPrint }`;
  `countLabel(label, count, truncated, failed)`.
- **`src/pages/IDCardsPage.jsx`** — draws the group switch and tabs from `idCardGroups`, keeps the counts,
  holds the waiting QR list (`useRequestList(listQrReprintRequests, 'pending')`, moved up from `QrRequestsTab`,
  enabled only for administrators through `waitingLists(me)`), renders `RequestSwitch` above the Temporary
  pass tabs.
- **New shared parts:** `useRequestList.js` (any request list as state, newest load wins) and
  `RequestParts.jsx` (request date, loading/error/empty states, status filter, "first 200" note).
- **Split `src/pages/idCards/PassRequestsTab.jsx`** into:
  - `PassRequestTable.jsx` — the request table, `DeclineDialog`, `REASON_LABELS`, `requestTargets`;
  - `PassApproveTab.jsx` — To approve, with `ApprovePasses` as its header;
  - `PassPrintTab.jsx` — To print;
  - `PassHistoryTab.jsx` — Temporary pass › Request history.
- **`src/pages/idCards/QrRequestsTab.jsx`** — waiting list with Select all and bulk add, the "Approved:
  needs action" table; exports `addSelectedToBatch(selected, nameOf, approve)` for tests.
- **New `src/pages/idCards/QrHistoryTab.jsx`** — Official QR ID › Request history.
- **`TempPassesTab.jsx`, `RecentlyApprovedTab.jsx`, `src/lib/idCardBatchLog.js`** — wording only (the batch
  log's "via Recently approved" becomes "via New learners").
- `requestsTabLabel` (from `IDCardsPage.jsx`) and `approvedTabLabel` (from `idCardQueue.js`) are removed;
  `countLabel` replaces them.

## Errors

- Waiting pass list fails: To approve and To print show "Could not load the requests" with Try again, and
  their counts are blank. Print by section keeps pausing printing, as today.
- Waiting QR list fails: Reprint requests shows the same error with Try again; its count and the group
  total leave it out.
- Bulk add or approve partly fails: the rest go through, and each failure is named with its reason.
- A request handled meanwhile by someone else: the server already refuses or skips it; the message says so
  and the list reloads.

## Testing

- **`idCardTabs.js`:** tabs for an administrator, a coordinator and a logistic operator; every old tab key;
  the landing tab with and without a saved tab; the split by `method` (a missing `method` is office); count
  labels for 0, n, cut lists and failed loads.
- **Page:** a coordinator's and a logistic operator's page never calls `listQrReprintRequests`: the page
  enables that list only from `waitingLists(me)`, which is tested per role (server-rendered tests do not run
  effects, so the call itself cannot be observed there).
- **`addSelectedToBatch`:** all added, some failing, all failing; names taken before the reload.
- **Component tests:** update `PassRequestsTab.test.js` into tests for the new tabs (one kind of tick box per
  tab, Decline on every row, the Lost confirmation, Prepared rows); `QrRequestsTab.test.js` for Select all,
  bulk add and the "Approved: needs action" table; `TempPassesTab.test.js` for the new labels;
  `RecentlyApprovedTab.test.js` for the new wording.
- **Browser check (synthetic preview):** `tests/browser/id-cards.html` runs the real page against an
  in-memory backend, as an administrator, a coordinator and a logistic operator. Each sees the right groups
  and tabs and lands on the right one; counts match the lists; Approve, Add to Saved batch (including a
  partial failure), Add to batch again and Decline work; an old saved tab opens its new tab. Preparing and
  printing passes is unchanged code and is not exercised there; server permissions are unchanged and
  already covered by the emulator suites.

## Release

SIMS hosting only, through the documented SIMS release-tree steps (never a root build). No rules,
functions, indexes or Parent App deploy.
