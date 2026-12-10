# Advisers print approved temporary passes — Design

Date: 2026-12-10
Status: Design approved in brainstorming 2026-12-10; written spec awaiting review. Not implemented.
Builds on: [2026-11-27-temp-pass-requests-design.md](2026-11-27-temp-pass-requests-design.md) and
[2026-11-28-temp-pass-request-switch-design.md](2026-11-28-temp-pass-request-switch-design.md) (both live).

## Goal

A class adviser asks, from the Parent App, to print a learner's temporary ID pass. After an
administrator or the Grade Level Coordinator approves it, the adviser saves the pass as a PDF or prints
it on their own printer: A4, four passes to a page. Asking the office to print stays available.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Self or office printing | The adviser chooses for each batch they send: **I'll print it myself** or **Print it at the office**. Neither is preselected, and Send waits for the choice. Office requests work as they do today. |
| 2 | Who approves self-printing | Administrators (every grade) and Grade Level Coordinators (own grade). Logistic Operators see these requests but cannot approve, decline or print them. |
| 3 | What approval does | Issues the pass. Lost: a new code, so the old one stops working at that moment. Damaged: the same code. New: a first code. |
| 4 | How long it can be printed | As often as needed while the pass is active. |
| 5 | Layout | A4 portrait, four per page, same card, size (85 × 134.8 mm) and positions as SIMS. Unused spaces stay blank. No photo: the dashed "Attach 1×1 photo" frame. |
| 6 | Output | **Save PDF** and **Print**, both made from the same page images in the Parent App. No PDF library and no server rendering. |
| 7 | Request switch | "Disable requests" stops new requests of both kinds. Approved passes can still be printed, and waiting ones can still be approved or declined. |

## Data

`temp_pass_requests/{id}` gains:

- `method`: `'self'` or `'office'`. Missing means `'office'`, so every existing request is unchanged.
- `status`: a new value, `'approved'`, used only by `self` requests.

Lifecycle of a `self` request: `pending` → `approved`, or `declined` (with a reason), or `withdrawn` by
the adviser while pending. It never becomes `printed`: the app cannot know whether paper came out.
`office` requests keep `pending` → `printed`, `declined` or `withdrawn`, and never become `approved`.

Approval stores `passCode`, `decidedBy` and `decidedAt` on the request.

**Printable.** An approved request can be printed only while all of these hold, checked on the server
each time:

- the caller filed it and is still the adviser of its section, and the school year is the current, open one;
- the learner can still be requested from that section (`passRequestBlocker`: enrolled there, active, has
  an LRN, no official card issued);
- the learner's pass is active for this year and LRN, and its code equals the request's `passCode`.

So a pass stops being printable when the official ID is issued, the pass is replaced or revoked, the
learner or adviser leaves the class, or the year ends. No trigger or clean-up job is needed. If two
approved requests for one learner are printable, only the newest is offered.

An approved request does not count toward the 40 waiting requests and does not block a new one. A learner
with an active pass still needs Lost or Damaged.

## Callables

| Name | Caller | Change |
|---|---|---|
| `requestTempPassesFn` | adviser | Takes `method` for the whole batch. Missing means `office`, so an older Parent App keeps working. Any other value is refused. |
| `getTempPassRequestsFn` | adviser | Each request also returns `method` and `printable`. Printable requests are always listed, however old, as waiting ones are. No code is returned. |
| `listTempPassRequestsFn` | pass printers | Also lists `approved`; rows return `method`. |
| `approveTempPassRequestsFn` (new) | administrator, Grade Level Coordinator | Approves 1–200 waiting `self` requests in the caller's grades, one transaction each; returns `approved` and `skipped` with reasons. Skips a request whose learner can no longer be requested. Refused as a whole when the principal's name or title is not set. |
| `getApprovedTempPassesFn` (new) | adviser | For 1–40 of the caller's requests, returns what the card needs: name, section line, LRN, code, whether there is a photo, and the principal's name and title. Requests that are not printable come back as skipped, with a reason and no code. |
| `fulfilTempPassRequestsFn`, `markTempPassRequestsPrintedFn` | pass printers | Skip `self` requests. |
| `declineTempPassRequestFn` | pass printers | A `self` request: only administrators and Grade Level Coordinators. |
| `withdrawTempPassRequestFn` | adviser | Unchanged; only waiting requests. |

`canApprovePasses(profile)` in `shared/tempPass.js` is the one definition of who approves: `admin` and
`glc`. The grade limit stays `passGrades`.

Photos still come from `getStudentPhotoFn`, which already allows the class adviser.

Approval writes the audit row `tempPassRequest.approved`. Each learner returned by
`getApprovedTempPassesFn` writes `tempPassRequest.opened`. Neither row holds the code. The new adviser
call has its own rate limit of 60 an hour.

## Notices

Same inbox item as today (`type: 'temp_pass_request'`), opening the Class tab. Approved: title "Temporary
pass approved", body "Temporary pass for {name} is approved. You can print it now." Declined is unchanged.

## SIMS

ID Cards → Requests:

- Filters: Waiting, **Approved**, Printed, Declined.
- A waiting `self` request carries the badge **Adviser will print** and cannot be ticked for office
  printing. Administrators and Grade Level Coordinators tick it for **Approve (n)**, or decline it.
  Logistic Operators see the row with "Needs approval" and no controls.
- Selecting for approval and selecting for office printing are separate, so one click never does both.
- Approving a batch that includes Lost requests asks for confirmation first: the old passes stop working.
- Afterwards it says how many were approved and lists the skipped learners with the reason.
- Approve is disabled, with the existing message, while the principal's name or title is missing.

Temporary passes tab: a learner with a waiting `self` request shows "Waiting for approval" and cannot be
ticked. After approval the learner can be printed there like anyone with an active pass.

## Parent App

The "Request temporary pass" sheet:

- **Choose learners** gains the two printing options above Send.
- **Ready to print** is a new view, listing printable passes with tick boxes and Select all. It shows how
  many A4 pages the choice makes and the reminder "Print in color on A4 at 100% scale. Four passes fit on
  a page." It stays available while requests are switched off.
- **Sent requests** shows "Approved" on printable requests and "Ended" on approved ones that no longer are.

Choosing **Make pages** asks the server for the passes, loads photos and builds the pages. Then **Save
PDF** and **Print** appear. They are separate taps because phones allow sharing and printing only straight
after a tap. Changing the selection discards the pages. Nothing is kept on the device or after the sheet
closes, apart from a PDF the adviser saved.

- Save PDF uses the existing `saveFile`: the share sheet on phones, a download on computers. File name:
  `temporary-passes-{section}-{date}.pdf`, without learner names.
- Print uses a print-only layer like the activation slip's, one page image per A4 page, with no extra
  blank page.

A learner whose photo is on record but cannot be loaded is left out and named, as in SIMS, so a pass never
prints without a photo by accident. The rest continue. If the passes cannot be fetched, nothing is made
and the error offers Try again.

## Drawing the pages

- `shared/tempPassCard.js` holds the card's measurements, colors, fixed texts, text fitting and section
  line, moved out of the SIMS card. The SIMS card draws from it with no visible change; the Parent App
  draws the same values on a canvas. This keeps the two outputs from drifting apart.
- Each A4 page is drawn at 300 dpi (2480 × 3508), one at a time to limit phone memory, and kept as a JPEG.
- A small writer in the Parent App wraps the JPEGs in a PDF, one 210 × 297 mm page each.
- The school logo is bundled with the Parent App. `qrcode`, already a dependency, loads only when pages are
  made. All of this is loaded on demand, so the initial load stays under 260 KB.

## Testing

- **Functions (emulator):** who can approve and decline `self` requests (administrator, own-grade and
  other-grade coordinator, Logistic Operator, Academic Coordinator); Lost, Damaged and New codes; office
  calls skip `self` requests; every condition that ends printing; another adviser gets no code; a missing
  `method` behaves as `office`; approved passes open while requests are off; no code in lists, notices or
  audit rows.
- **SIMS:** badges, filters and controls for each role; separate selections; the Lost confirmation; card
  output unchanged after the move.
- **Parent App:** the required choice; Ready to print and Ended states; page counts for 1, 4, 5 and 8
  passes; blank spaces; a valid PDF with A4 pages; skipped learners named.
- **By hand, before advisers are told:** one PDF and one direct print from a phone and a computer; measure
  85 × 134.8 mm and the 1 × 1 inch photo area; scan a printed pass at the gate; check long names and long
  SHS section lines.

## Release

Base each step on production, not `master`: read the newest records under `docs/audits/deployments/`
first. Order:

1. Functions by name: the two new ones, plus `requestTempPassesFn`, `getTempPassRequestsFn`,
   `listTempPassRequestsFn`, `fulfilTempPassRequestsFn`, `markTempPassRequestsPrintedFn` and
   `declineTempPassRequestFn`.
2. SIMS, ported onto the live release tree.
3. Parent App.

Advisers therefore cannot ask to print before someone can approve. The existing `temp_pass_requests`
indexes cover the Approved list, the collection stays closed to clients, and the kiosk checks codes as it
does now, so no index, rules or kiosk change is expected.

## Known limits

- A saved PDF can be printed or shared again at any time. Revoking or replacing the pass stops every copy
  at the gate.
- Only administrators can revoke a pass. A Grade Level Coordinator who approved one by mistake asks an
  administrator.

## Out of scope

Printing without approval, approving from the Parent App, approval by Logistic Operators or Academic
Coordinators, changes to the card design, other paper sizes, and recording whether a pass was actually
printed.
