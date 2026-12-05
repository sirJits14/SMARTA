# Learner rows: formal names, A–Z, latest kiosk tap — design

Date: 2026-12-04. Surfaces: Parent App Home (parent's children) and School mode Class tab (adviser roster).
Mode: Operate. Visual reference: the phone's Messages list (avatar, bold name, time at right, muted preview,
chevron, blue unread dot), which `.learner-row` already follows.

## Problem

- The adviser's Class list shows "Juan S. Dela Cruz", sorted by first name, split into three groups (In school,
  Flagged, Absent or no gate entry). A learner moves between groups through the day and is hard to find.
- Under each name the adviser sees an attendance word (Present, No gate entry, a flag line), not what the kiosk saw.
- Neither list says when a learner last tapped if they have no tap today.

## Decisions (confirmed with the user)

1. **Names** read `Last Name, First Name M.` in display case on both lists, for example `Dela Cruz, Juan S.`
   (suffix kept at the end: `Cruz, Juan S. Jr.`). This is the existing `formalName` plus `nameCase`.
2. **Adviser list:** one A–Z list by last name, then first name (then studentId), case- and accent-insensitive.
   The three groups go away; the summary line (`N entered · N flagged`) stays.
3. **Parent list:** order unchanged: boys, then girls, each by last name (`orderLearners`).
4. **Subtitle = latest kiosk tap.**
   - Tapped today: subtitle `Entered` or `Left`; the tap time at the right (`07:10 AM`, the app's existing
     `formatScanTime` format).
   - No tap today: subtitle `Last tap: Left, 4:32 PM` (or `Entered`); the day at the right: `Yesterday`, else
     `Dec 3` (with the year only when it is not this year).
   - Never tapped (no recent events): subtitle `No tap yet`; nothing at the right.
   - Parent list keeps the section after the tap: `Entered · Grade 7 – Rizal`.
5. **Status badge** at the right end of the subtitle line, adviser list only: `Absent`, `Late`, `Excused`, or `Flagged`.
   Present shows no badge. Flagged wins over the others. The flag reason and who flagged it are no longer on the row;
   they stay on the learner's history screen (already shown there).
6. **Blue dot** in the left margin when the learner's latest tap today is an Entrance (in school now). No dot after an
   Exit or with no tap today. Replaces today's green arrive / slate leave marks on Home.
7. **Avatar:** the learner's photo when one exists, else initials (as today).

## Row anatomy

```
 •  (photo)  Dela Cruz, Juan S.                07:10 AM  ›
             Entered                            [Late]
```

- Left margin: 8 px blue dot (`--t-primary`), vertically centered, `aria-hidden`; the row's accessible text says
  "in school" instead.
- Avatar 46 px circle (existing `.learner-avatar`); a photo fills it with `object-fit: cover`.
- Top line: name (17 px, 600, up to two lines, then ellipsis; one line cut look-alike names at 320 px), then the time or day (15 px, muted, tabular numerals), then the chevron.
- Second line: the tap text (15 px, muted, up to 2 lines on Home where the section follows; one line on the Class list),
  then the badge pinned right.
- Badge: existing `.class-chip` shape. Absent and Flagged use the feedback tint (`--t-feedback-bg` / `--t-feedback-ink`);
  Late and Excused use the neutral tint (`--t-tint` / `--t-primary-deep`). Text, never color alone.
- Selecting (adviser): the avatar becomes the check circle, as today. Only learners who entered and are not flagged can
  be ticked (the old "In school" rule); other rows are dimmed and not pickable while selecting.
- The trailing single-row `Flag` / `Restore` link stays: `Flag` on learners who entered and are not flagged,
  `Restore` on flagged learners, nothing on the rest.
- Removal pending chip stays beside the name.

## Data

### Parent Home (no backend change)

`learners/{id}` already carries `today` (with `events`) and `recent` (the last 10 recorded taps, newest first, each
`{ kind, scannedDate, scannedTime }`). The row uses `latestScan(today, todayDate)`; when that is null it uses `recent[0]`
whose `scannedDate` is before today. If `recent` is empty: `No tap yet`.

### Adviser roster (one function change)

Advisers cannot read `learners/{id}` (rules allow linked parents and admins only), so `getSchoolRoster` adds, per row:

- `formalName` (from `formalName(student)`), `lastName`, `firstName` (trimmed), used for the label and the sort;
- `lastTap: { kind: 'in'|'out', date: 'YYYY-MM-DD', time: 'HH:MM' } | null` — only when `input.date` is today
  (Manila): the newest of `learners/{id}.today.events` (today) or `learners/{id}.recent[0]`. Read in the same
  transaction as the students (one more `get` per learner; a class is at most ~60).
- Rows sorted on the server by last name, first name, studentId (`localeCompare` 'en', sensitivity 'base');
  the client sorts again with the same comparator so an older server still lists A–Z.
- `displayName` stays in the response for older clients and for sheets (Flag, Photos, passes) that still use it.

### Past days on the adviser list

When the adviser picks a past day, `lastTap` is not sent. The subtitle shows that day's latest gate time from the
existing `gate` fields (`pmTimeOut`, `pmTimeIn`, `timeOut`, `timeIn`, latest wins) as `Entered` / `Left`, or
`No tap that day`. No blue dot on past days.

## Photos

Photos come from a callable, one learner per call, held in memory only. To keep a 40-learner class from firing 40 calls
at once:

- Only rows whose `photoUpdatedAt` is set ask for a photo (roster rows already carry it; `learners/{id}` has it on Home).
- A row asks only when it scrolls near the screen (IntersectionObserver, 200 px margin), at most 4 requests at a time,
  through the existing `createPhotoCache` / `useStudentPhoto` path.
- Until the photo arrives, and on any error, the initials show. No spinner in the row.

## States

- Loading, error, empty class, ended school year, past day: unchanged screens and banners.
- A learner with a long name: two lines, then ellipsis; the full name is in the accessible label. At 320 px the chevron is hidden on Class rows so the name keeps room.
- Accessible label of a row: `Dela Cruz, Juan S., in school, Entered 07:10 AM, Late` (parts omitted when absent).

## Out of scope

The learner history screen, sheets (Flag, Photos, passes, QR, SF2), SIMS, kiosk, the parent's order (boys then girls),
notification texts.

## Files

- `shared/learnerTap.js` (new, pure, used by functions and Parent) — pick the latest tap from a learner summary
  (`latestTap`), a past day's latest gate time (`gateTap`), and the A–Z comparator (`compareLearners`); with unit tests.
- `functions/src/handlers/sessionAttendance.js` — roster rows: `formalName`, `lastName`, `firstName`, `lastTap`, A–Z sort.
- `parent/src/lib/lastTap.js` (new, pure) — subtitle and right-hand label from a tap and today's date
  (`Entered` / `Last tap: Left, 04:32 PM` / `Yesterday` / `Dec 3`), status badge, row label; with unit tests.
- `parent/src/lib/learnerOrder.js` (`orderRoster`), `parent/src/lib/classSession.js` (`canFlag`).
- `parent/src/components/HomeLearnerRow.jsx` (new, moved out of `Home.jsx`) — earlier-tap fallback, blue dot, photo avatar.
- `parent/src/screens/school/ClassTab.jsx` — one list, new row (exported `ClassRow`), badge, selection rule.
- `parent/src/components/LearnerAvatar.jsx` (new), `parent/src/hooks/useNearScreen.js` (new), and a 4-at-a-time limiter
  in `parent/src/lib/studentPhoto.js` used by `useStudentPhoto` — photo-or-initials with lazy, limited loading.
- `parent/src/app.css`, `parent/src/screens/school/ClassTab.css` — dot, photo avatar, badge, dimmed rows.
- `parent/src/strings.js` — new copy.

## Release

- Functions: `getSchoolRosterFn` only, **by name**, from the live functions base (master holds the coordinator rollout;
  the change is ported into the prepared backend tree, as in earlier releases). Deploy before Parent; the old Parent
  ignores the new fields.
- Parent: `hosting:parent` from merged master, byte-checked, recorded under `docs/audits/deployments/`.
- The user runs both publish scripts.

## Testing

- Unit: the two `lastTap` helpers (today, yesterday, older, this year vs not, never tapped, past day from gate fields),
  the comparator (Dela Cruz vs de la Cruz, accents, ties), badge choice, roster sort and `lastTap` in the functions
  emulator test for `getSchoolRoster`.
- Browser: Home and Class tab on the emulator at 375 px and 320 px, light and dark: names, order, dot, subtitle,
  badge, selection, photos loading only near the screen.
