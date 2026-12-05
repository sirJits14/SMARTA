# Learner rows: formal names, A–Z, latest kiosk tap — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Learner rows on Parent Home and the adviser's Class tab read `Last, First M.`, the Class tab is one A–Z list, and each row's subtitle is the learner's latest kiosk tap (today, else the previous tap), with a blue "in school" dot, a status badge (Class tab) and the learner's photo.

**Architecture:** Pure helpers in `shared/learnerTap.js` pick the latest tap from a `learners/{id}` summary and sort learners; the `getSchoolRoster` callable uses them to add `formalName`, `lastName`, `firstName` and `lastTap` to each row (advisers cannot read `learners/{id}`), sorted A–Z. The Parent App turns a tap into row text (`parent/src/lib/lastTap.js`), renders it in a Home row component and the Class tab row, and shows photos through a new `LearnerAvatar` that loads only near the screen, at most 4 at a time.

**Tech Stack:** React 19 + Vite (Parent App), Vitest (node environment, static render with `react-dom/server`; no DOM library), Firebase Functions v2 callables, Firestore emulator tests.

## Global Constraints

- Names read `Last Name, First Name M.` in display case on both lists, e.g. `Dela Cruz, Juan S.`; suffix at the end (`Cruz, Juan S. Jr.`). Use the existing `formalName` (server) plus `nameCase` / `listName` (Parent).
- Adviser list: one A–Z list by last name, then first name, then studentId (`localeCompare` with `'en'`, `{ sensitivity: 'base' }`). The three groups go away; the summary line (`N entered · N flagged`) stays.
- Parent list order is unchanged: boys, then girls, each by last name (`orderLearners`).
- Subtitle = latest kiosk tap:
  - tapped today: `Entered` or `Left`; the tap time at the right;
  - no tap today: `Last tap: Left, 04:32 PM` (or `Entered`); at the right `Yesterday`, else `Dec 3`, with the year only when it is not this year (`Dec 3, 2025`);
  - never tapped: `No tap yet`, nothing at the right;
  - Parent Home keeps the section after the tap: `Entered · Grade 7 – Rizal`.
- Times use the app's existing `formatScanTime` (`07:10 AM`, hours padded), as everywhere else in the Parent App.
- Badge, adviser list only: `Absent`, `Late`, `Excused`, or `Flagged`. Present shows none. Flagged wins. Absent and Flagged use `--t-feedback-bg` / `--t-feedback-ink`; Late and Excused use the neutral `.class-chip` tint (`--t-tint` / `--t-primary-deep`). The flag reason and "by …" leave the row.
- Blue dot: 8 px, `--t-primary`, `aria-hidden`, in the left margin, only when the latest tap is today's and an Entrance. It replaces the green/slate arrive/leave marks on Home. No dot on past days.
- Avatar: photo (`object-fit: cover`) when the learner has `photoUpdatedAt`, else initials. A photo is asked for only when the row is within 200 px of the screen, at most 4 photo requests at a time; initials show until it loads and on any error. No spinner.
- Selecting (adviser): only learners who entered and are not flagged (and not marked absent) can be ticked; other rows are dimmed and not pickable while selecting. The trailing `Flag` / `Restore` link stays (`Flag` on those learners, `Restore` on flagged learners, nothing on the rest). The `Removal pending` chip stays beside the name.
- Accessible label of a row: `Dela Cruz, Juan S., in school, Entered 07:10 AM, Late` (parts omitted when absent).
- `getSchoolRoster` keeps `displayName` in every row. `lastTap` is sent only when `input.date` is today in Manila (`null` when the learner never tapped); past days omit it and the client uses the row's `gate` times (`No tap that day` when none).
- Copy lives in `parent/src/strings.js`; strings must not contain `location`, `tracking` or `live` (`FORBIDDEN`), and a key must never be defined twice with different text.
- Worktree rules: `node_modules` in root, `functions/` and `parent/` are junctions to the main checkout. Never run `npm install` or `npm ci` here. Never kill `node` processes by name; stop only a process you started, by its PID.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

| File | Responsibility |
|---|---|
| `shared/learnerTap.js` (new) | `latestTap(summary, todayDate)`, `gateTap(gate, date)`, `compareLearners(a, b)` — pure; used by functions and Parent |
| `shared/learnerTap.test.js` (new) | Unit tests (root Vitest) |
| `functions/src/handlers/sessionAttendance.js` | `getSchoolRoster`: new row fields, `lastTap`, A–Z sort |
| `functions/test/emulator/sessionAttendance.test.js` | Emulator tests for the roster rows |
| `parent/src/lib/lastTap.js` (new) | `dayLabel`, `tapLine`, `statusBadge`, `rowLabel` — row text from a tap |
| `parent/src/lib/lastTap.test.js` (new) | Unit tests |
| `parent/src/lib/learnerOrder.js` | `orderRoster(rows)` (A–Z, works with older servers too) |
| `parent/src/lib/classSession.js` | `canFlag(row, session)`; `groupRoster` uses it |
| `parent/src/lib/studentPhoto.js` | `createLimiter(limit)` |
| `parent/src/hooks/useStudentPhoto.js` | Photo requests go through a 4-at-a-time limiter |
| `parent/src/hooks/useNearScreen.js` (new) | True once an element is within 200 px of the screen |
| `parent/src/components/LearnerAvatar.jsx` (new) | Photo-or-initials circle |
| `parent/src/components/HomeLearnerRow.jsx` (new) | Home's row (moved out of `Home.jsx` so it can be tested) |
| `parent/src/screens/Home.jsx` | Uses `HomeLearnerRow` |
| `parent/src/screens/school/ClassTab.jsx` | One A–Z list, exported `ClassRow` |
| `parent/src/app.css` | Dot, photo avatar; arrive/leave marks removed |
| `parent/src/screens/school/ClassTab.css` | Badge line, alert chip, dimmed rows; group styles removed |
| `parent/src/strings.js` | New copy |

---

### Task 1: Shared tap and sort helpers

**Files:**
- Create: `shared/learnerTap.js`
- Test: `shared/learnerTap.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `latestTap(summary: { today?, recent? } | null | undefined, todayDate: 'YYYY-MM-DD') => { kind: 'in'|'out', date: 'YYYY-MM-DD', time: 'HH:MM' } | null`
  - `gateTap(gate: { timeIn?, timeOut?, pmTimeIn?, pmTimeOut? } | null | undefined, date: 'YYYY-MM-DD') => same tap shape | null`
  - `compareLearners(a: { lastName?, firstName?, studentId? }, b) => number`

- [ ] **Step 1: Write the failing test** — `shared/learnerTap.test.js`

```js
import { describe, expect, it } from 'vitest';
import { latestTap, gateTap, compareLearners } from './learnerTap.js';

const TODAY = '2026-12-04';

describe('latestTap', () => {
  it('takes the last of today\'s events', () => {
    const summary = { today: { date: TODAY, events: [{ kind: 'in', time: '07:10' }, { kind: 'out', time: '16:32' }] }, recent: [] };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'out', date: TODAY, time: '16:32' });
  });
  it('reads older summaries that only keep firstIn and lastOut', () => {
    const summary = { today: { date: TODAY, status: 'in', firstIn: { time: '07:10' }, lastOut: { time: '06:50' } } };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'in', date: TODAY, time: '07:10' });
  });
  it('falls back to the newest tap before today', () => {
    const summary = {
      today: { date: '2026-12-03', events: [{ kind: 'out', time: '16:32' }] },
      recent: [{ kind: 'out', scannedDate: '2026-12-03', scannedTime: '16:32' }, { kind: 'in', scannedDate: '2026-12-03', scannedTime: '07:05' }],
    };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'out', date: '2026-12-03', time: '16:32' });
  });
  it('skips today\'s entries in recent when today has no events', () => {
    const summary = {
      today: { date: TODAY, events: [] },
      recent: [{ kind: 'in', scannedDate: TODAY, scannedTime: '07:00' }, { kind: 'in', scannedDate: '2026-12-02', scannedTime: '06:58' }],
    };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'in', date: '2026-12-02', time: '06:58' });
  });
  it('skips malformed entries', () => {
    const summary = { recent: [{ kind: 'x', scannedDate: '2026-12-03', scannedTime: '16:32' }, { kind: 'out', scannedDate: '2026-12-01', scannedTime: '16:00' }] };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'out', date: '2026-12-01', time: '16:00' });
  });
  it('is null when the learner never tapped', () => {
    expect(latestTap(null, TODAY)).toBeNull();
    expect(latestTap({}, TODAY)).toBeNull();
    expect(latestTap({ today: { date: TODAY, events: [] }, recent: [] }, TODAY)).toBeNull();
  });
});

describe('gateTap', () => {
  it('takes the latest gate time of the day', () => {
    expect(gateTap({ timeIn: '07:10', timeOut: '11:58', pmTimeIn: '12:50', pmTimeOut: null }, '2026-12-01'))
      .toEqual({ kind: 'in', date: '2026-12-01', time: '12:50' });
    expect(gateTap({ timeIn: '07:10', timeOut: '16:00' }, '2026-12-01')).toEqual({ kind: 'out', date: '2026-12-01', time: '16:00' });
  });
  it('is null with no gate times', () => {
    expect(gateTap({ timeIn: null, timeOut: null }, '2026-12-01')).toBeNull();
    expect(gateTap(undefined, '2026-12-01')).toBeNull();
  });
});

describe('compareLearners', () => {
  const ids = (rows) => [...rows].sort(compareLearners).map((r) => r.studentId);
  it('sorts by last name, then first name, then studentId', () => {
    expect(ids([
      { studentId: '3', lastName: 'Dy', firstName: 'Ben' },
      { studentId: '2', lastName: 'Cruz', firstName: 'Ben' },
      { studentId: '1', lastName: 'Cruz', firstName: 'Ana' },
      { studentId: '0', lastName: 'Cruz', firstName: 'Ana' },
    ])).toEqual(['0', '1', '2', '3']);
  });
  it('ignores case and accents', () => {
    expect(ids([
      { studentId: 'a', lastName: 'Dela Cruz', firstName: 'Ben' },
      { studentId: 'b', lastName: 'dela cruz', firstName: 'Ana' },
    ])).toEqual(['b', 'a']);
    expect(ids([
      { studentId: 'a', lastName: 'Peña', firstName: 'Carlo' },
      { studentId: 'b', lastName: 'Pena', firstName: 'Ana' },
    ])).toEqual(['b', 'a']);
  });
  it('treats missing names as empty', () => {
    expect(ids([{ studentId: 'b', lastName: 'Abad' }, { studentId: 'a' }])).toEqual(['a', 'b']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run (repo root): `npx vitest run shared/learnerTap.test.js`
Expected: FAIL — cannot resolve `./learnerTap.js`.

- [ ] **Step 3: Write the implementation** — `shared/learnerTap.js`

```js
// A learner's latest kiosk tap and the A–Z order of a class, shared by the
// Parent App and the roster function so both read a learner the same way.
const KINDS = new Set(['in', 'out']);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const tap = (kind, date, time) => (KINDS.has(kind) && DATE.test(date || '') && HHMM.test(time || '') ? { kind, date, time } : null);

// Today's taps, earliest first. Older summaries keep only firstIn/lastOut; their status says which came last.
function todayEvents(today) {
  if (Array.isArray(today.events)) return today.events;
  const legacy = [
    today.firstIn && { kind: 'in', time: today.firstIn.time },
    today.lastOut && { kind: 'out', time: today.lastOut.time },
  ].filter(Boolean);
  if (today.status === 'in') legacy.reverse();
  return legacy;
}

// summary is learners/{id} ({ today, recent }, recent newest first). The newest tap of todayDate,
// else the newest recorded tap before it, as { kind, date, time }; null when there is none.
export function latestTap(summary, todayDate) {
  const today = summary?.today;
  if (today && today.date === todayDate) {
    const events = todayEvents(today);
    const last = events[events.length - 1];
    const found = last && tap(last.kind, todayDate, last.time);
    if (found) return found;
  }
  const recent = Array.isArray(summary?.recent) ? summary.recent : [];
  for (const entry of recent) {
    if (typeof entry?.scannedDate !== 'string' || entry.scannedDate >= todayDate) continue;
    const found = tap(entry.kind, entry.scannedDate, entry.scannedTime);
    if (found) return found;
  }
  return null;
}

const GATE = [['timeIn', 'in'], ['timeOut', 'out'], ['pmTimeIn', 'in'], ['pmTimeOut', 'out']];
// A past day on the adviser's roster: the latest of the day's gate times; at the same minute the later field wins.
export function gateTap(gate, date) {
  let best = null;
  for (const [key, kind] of GATE) {
    const found = tap(kind, date, gate?.[key]);
    if (found && (!best || found.time >= best.time)) best = found;
  }
  return best;
}

const byText = (a, b) => String(a || '').localeCompare(String(b || ''), 'en', { sensitivity: 'base' });
// A–Z by last name, then first name, then studentId; case and accents ignored.
export const compareLearners = (a, b) => byText(a.lastName, b.lastName) || byText(a.firstName, b.firstName) || byText(a.studentId, b.studentId);
```

- [ ] **Step 4: Run test to verify it passes**

Run (repo root): `npx vitest run shared/learnerTap.test.js`
Expected: PASS (11 tests).

- [ ] **Step 5: Commit**

```bash
git add shared/learnerTap.js shared/learnerTap.test.js
git commit -m "feat(shared): latest kiosk tap and A-Z learner order helpers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Roster rows carry the formal name and latest tap, sorted A–Z

**Files:**
- Modify: `functions/src/handlers/sessionAttendance.js` (imports at the top; `getSchoolRoster`, the `students`/`rows`/`rows.sort` lines)
- Test: `functions/test/emulator/sessionAttendance.test.js` (new `describe` at the end of the file)

**Interfaces:**
- Consumes: `latestTap`, `compareLearners` from `shared/learnerTap.js` (Task 1). Functions import shared code from `functions/shared/`, a git-ignored copy written by `node scripts/syncShared.mjs`; import it as `../../shared/learnerTap.js`. `formalName` already exists in `functions/src/lib/format.js`.
- Produces: each roster row gains `formalName: string`, `lastName: string`, `firstName: string`, and — only when `input.date === nowDate(deps)` — `lastTap: { kind, date, time } | null`. Rows are sorted with `compareLearners`. `displayName` and every existing field stay.

- [ ] **Step 1: Write the failing tests** — append to `functions/test/emulator/sessionAttendance.test.js`

The file's `now()` is `2026-09-21T10:00:00+08:00`, so `2026-09-21` is "today". Seed data: `students/S1` = Ana B. Cruz (enrolled in SEC1), `students/S2` = Ben Dy (not enrolled).

```js
describe('roster rows', () => {
  const enrollS2 = () => db().doc('enrollments/S2_2026-2027').set({ studentId: 'S2', sectionId: 'SEC1', schoolYear: '2026-2027', status: 'enrolled' });
  const roster = (date = '2026-09-21', uid = 'teacher') => getSchoolRoster(deps(uid), { sectionId: 'SEC1', date });

  it('lists learners A–Z by last name with their formal names', async () => {
    // "Al Dy" sorts before "Ana B. Cruz" by display name, after it by last name.
    await db().doc('students/S2').update({ firstName: 'Al' });
    await enrollS2();
    const { rows } = await roster();
    expect(rows.map((r) => r.studentId)).toEqual(['S1', 'S2']);
    expect(rows[0]).toMatchObject({ displayName: 'Ana B. Cruz', formalName: 'Cruz, Ana B.', lastName: 'Cruz', firstName: 'Ana' });
  });

  it('adds today\'s latest kiosk tap, from today or an earlier day', async () => {
    await enrollS2();
    await db().doc('learners/S1').set({ today: { date: '2026-09-21', events: [{ kind: 'in', time: '07:10' }, { kind: 'out', time: '09:30' }] }, recent: [] });
    await db().doc('learners/S2').set({ today: { date: '2026-09-18', events: [{ kind: 'out', time: '16:32' }] }, recent: [{ id: 'e1', kind: 'out', scannedDate: '2026-09-18', scannedTime: '16:32' }] });
    const { rows } = await roster();
    expect(rows.find((r) => r.studentId === 'S1').lastTap).toEqual({ kind: 'out', date: '2026-09-21', time: '09:30' });
    expect(rows.find((r) => r.studentId === 'S2').lastTap).toEqual({ kind: 'out', date: '2026-09-18', time: '16:32' });
  });

  it('sends null for a learner who never tapped, and no tap at all for a past day', async () => {
    expect((await roster()).rows[0].lastTap).toBeNull();
    const past = await roster('2026-09-20', 'admin');
    expect(past.rows[0]).not.toHaveProperty('lastTap');
    expect(past.rows[0].formalName).toBe('Cruz, Ana B.');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run (repo root): `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/sessionAttendance.test.js"`
Expected: the three new tests FAIL (order is `['S2', 'S1']`; `formalName` and `lastTap` are undefined). The existing tests still pass.

- [ ] **Step 3: Implement** — `functions/src/handlers/sessionAttendance.js`

Change the format import and add the shared import (top of file):

```js
import { fullName, formalName } from '../lib/format.js';
import { latestTap, compareLearners } from '../../shared/learnerTap.js';
```

In `getSchoolRoster`, replace these lines:

```js
    const students = await Promise.all(enrollments.docs.map(doc => tx.get(deps.db.doc(`students/${doc.data().studentId}`))));
    const rows = students.filter(s => s.exists).map(s => {
      const photoUpdatedAt = s.data().photo?.updatedAt?.toMillis?.();
      return { ...projection(attendance, s.id), displayName: fullName(s.data()), ...(photoUpdatedAt ? { photoUpdatedAt } : {}) };
    });
    rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
```

with:

```js
    const students = (await Promise.all(enrollments.docs.map(doc => tx.get(deps.db.doc(`students/${doc.data().studentId}`))))).filter(s => s.exists);
    // Advisers cannot read learners/{id}, so today's roster carries each learner's latest kiosk tap.
    const isToday = input.date === nowDate(deps);
    const summaries = isToday ? await Promise.all(students.map(s => tx.get(deps.db.doc(`learners/${s.id}`)))) : [];
    const rows = students.map((s, i) => {
      const student = s.data();
      const photoUpdatedAt = student.photo?.updatedAt?.toMillis?.();
      return {
        ...projection(attendance, s.id), displayName: fullName(student), formalName: formalName(student),
        lastName: (student.lastName || '').trim(), firstName: (student.firstName || '').trim(),
        ...(isToday ? { lastTap: latestTap(summaries[i].data(), input.date) } : {}),
        ...(photoUpdatedAt ? { photoUpdatedAt } : {}),
      };
    });
    rows.sort(compareLearners);
```

- [ ] **Step 4: Run the tests to verify they pass**

Run (repo root): `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/sessionAttendance.test.js"`
Expected: PASS, all tests in the file.

- [ ] **Step 5: Commit**

```bash
git add functions/src/handlers/sessionAttendance.js functions/test/emulator/sessionAttendance.test.js
git commit -m "feat(functions): roster rows with formal names, latest kiosk tap, A-Z order" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Parent row text, badge, A–Z order and copy

**Files:**
- Create: `parent/src/lib/lastTap.js`, `parent/src/lib/lastTap.test.js`
- Modify: `parent/src/lib/learnerOrder.js` (add `orderRoster`), `parent/src/lib/learnerOrder.test.js`
- Modify: `parent/src/lib/classSession.js` (add `canFlag`, use it in `groupRoster`), `parent/src/lib/classSession.test.js`
- Modify: `parent/src/strings.js` (new keys before the closing `};`)

**Interfaces:**
- Consumes: `compareLearners` from `shared/learnerTap.js` (Task 1) — import path from `parent/src/lib/` is `../../../shared/learnerTap.js`. `formatScanTime` from `../../../shared/dates.js`.
- Produces:
  - `dayLabel(date, todayDate) => string` — `'Yesterday'` | `'Dec 3'` | `'Dec 3, 2025'`
  - `tapLine(tap | null, todayDate, { none }?) => { text: string, when: string, inSchool: boolean }`
  - `statusBadge(row, session) => { label: string, tone: 'alert' | 'calm' } | null`
  - `rowLabel({ name, line, inSchool, badge, extra }) => string`
  - `orderRoster(rows) => rows` (new array, A–Z)
  - `canFlag(row, session) => boolean`
  - Strings: `tapEntered`, `tapLeft`, `tapEarlier`, `tapNone`, `tapNoneThatDay`, `tapYesterday`, `tapInSchool`, `badgeAbsent`, `badgeLate`, `badgeExcused`, `badgeFlagged`, `classLearnersLabel`, `classFlagAction`, `classRestoreAction`, `classHintSelect`, `classHintFlag`, `classHintNoEntry`.

- [ ] **Step 1: Add the strings** — `parent/src/strings.js`, before the closing `};` of `S`

First check none of these keys exist: `grep -nE "^  (tap|badge)[A-Z]|^  class(LearnersLabel|FlagAction|RestoreAction|Hint)" parent/src/strings.js` should print nothing.

```js
  tapEntered: 'Entered',
  tapLeft: 'Left',
  tapEarlier: 'Last tap: {kind}, {time}',
  tapNone: 'No tap yet',
  tapNoneThatDay: 'No tap that day',
  tapYesterday: 'Yesterday',
  tapInSchool: 'in school',
  badgeAbsent: 'Absent',
  badgeLate: 'Late',
  badgeExcused: 'Excused',
  badgeFlagged: 'Flagged',
  classLearnersLabel: 'Learners',
  classFlagAction: 'Flag',
  classRestoreAction: 'Restore',
  classHintSelect: 'Tick each learner who isn’t in class, then Flag.',
  classHintFlag: 'Tap a learner for history, or Flag one who isn’t in class.',
  classHintNoEntry: 'No gate entries yet for this session.',
```

- [ ] **Step 2: Write the failing tests**

`parent/src/lib/lastTap.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { dayLabel, tapLine, statusBadge, rowLabel } from './lastTap.js';

const TODAY = '2026-12-04';

describe('dayLabel', () => {
  it('names yesterday, then the date, with the year only for another year', () => {
    expect(dayLabel('2026-12-03', TODAY)).toBe('Yesterday');
    expect(dayLabel('2026-11-30', '2026-12-01')).toBe('Yesterday');
    expect(dayLabel('2025-12-31', '2026-01-01')).toBe('Yesterday');
    expect(dayLabel('2026-12-02', TODAY)).toBe('Dec 2');
    expect(dayLabel('2025-12-02', TODAY)).toBe('Dec 2, 2025');
  });
});

describe('tapLine', () => {
  it('shows today\'s tap with its time, and marks an entrance as in school', () => {
    expect(tapLine({ kind: 'in', date: TODAY, time: '07:10' }, TODAY)).toEqual({ text: 'Entered', when: '07:10 AM', inSchool: true });
    expect(tapLine({ kind: 'out', date: TODAY, time: '16:32' }, TODAY)).toEqual({ text: 'Left', when: '04:32 PM', inSchool: false });
  });
  it('shows an earlier tap with the day at the right', () => {
    expect(tapLine({ kind: 'out', date: '2026-12-03', time: '16:32' }, TODAY)).toEqual({ text: 'Last tap: Left, 04:32 PM', when: 'Yesterday', inSchool: false });
    expect(tapLine({ kind: 'in', date: '2026-11-28', time: '07:01' }, TODAY)).toEqual({ text: 'Last tap: Entered, 07:01 AM', when: 'Nov 28', inSchool: false });
  });
  it('says so when there is no tap', () => {
    expect(tapLine(null, TODAY)).toEqual({ text: 'No tap yet', when: '', inSchool: false });
    expect(tapLine(null, TODAY, { none: 'No tap that day' }).text).toBe('No tap that day');
  });
});

describe('statusBadge', () => {
  const row = (am) => ({ studentId: 'S1', am });
  it('shows Flagged over everything else', () => {
    expect(statusBadge(row({ status: 'A', overrideActive: true }), 'am')).toEqual({ label: 'Flagged', tone: 'alert' });
  });
  it('shows Absent, Late and Excused', () => {
    expect(statusBadge(row({ status: 'A' }), 'am')).toEqual({ label: 'Absent', tone: 'alert' });
    expect(statusBadge(row({ status: 'L' }), 'am')).toEqual({ label: 'Late', tone: 'calm' });
    expect(statusBadge(row({ status: 'E' }), 'am')).toEqual({ label: 'Excused', tone: 'calm' });
  });
  it('shows nothing for Present, no scan, or a missing session', () => {
    expect(statusBadge(row({ status: 'P' }), 'am')).toBeNull();
    expect(statusBadge(row({ status: 'no_scan' }), 'am')).toBeNull();
    expect(statusBadge(row(undefined), 'pm')).toBeNull();
  });
});

describe('rowLabel', () => {
  it('reads name, in school, tap, badge and extras in order', () => {
    const line = { text: 'Entered', when: '07:10 AM', inSchool: true };
    expect(rowLabel({ name: 'Dela Cruz, Juan S.', line, inSchool: true, badge: { label: 'Late' } }))
      .toBe('Dela Cruz, Juan S., in school, Entered 07:10 AM, Late');
  });
  it('leaves out what is missing', () => {
    expect(rowLabel({ name: 'Cruz, Ana B.', line: { text: 'No tap yet', when: '' }, inSchool: false, extra: ['Grade 7 – Rizal', ''] }))
      .toBe('Cruz, Ana B., No tap yet, Grade 7 – Rizal');
  });
});
```

Append to `parent/src/lib/learnerOrder.test.js` (add `orderRoster` to its existing import from `./learnerOrder.js`):

```js
describe('orderRoster', () => {
  it('lists the class A–Z by last name, splitting display names from an older server', () => {
    const rows = [
      { studentId: '2', lastName: 'Dy', firstName: 'Al', displayName: 'Al Dy' },
      { studentId: '1', lastName: 'Cruz', firstName: 'Ana', displayName: 'Ana B. Cruz' },
      { studentId: '3', displayName: 'Carlo Abad Jr.' },
    ];
    expect(orderRoster(rows).map((r) => r.studentId)).toEqual(['3', '1', '2']);
    expect(rows.map((r) => r.studentId)).toEqual(['2', '1', '3']);
  });
});
```

If `learnerOrder.test.js` does not import `describe`/`it`/`expect` already, it does — it is an existing Vitest file; only extend its import line.

Append to `parent/src/lib/classSession.test.js` (add `canFlag` to its import from `./classSession.js`; the file already defines a `row(id, gate, am)` helper — read it before writing, and use it the same way the `groupRoster` test does):

```js
describe('canFlag', () => {
  it('allows only learners who entered, are not flagged and not marked absent', () => {
    expect(canFlag(row('in', { timeIn: '07:10' }), 'am')).toBe(true);
    expect(canFlag(row('none'), 'am')).toBe(false);
    expect(canFlag(row('flag', { timeIn: '07:12' }, { status: 'A', overrideActive: true }), 'am')).toBe(false);
    expect(canFlag(row('absent', { timeIn: '07:20' }, { status: 'A' }), 'am')).toBe(false);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run (repo root): `npm --prefix parent test -- src/lib/lastTap.test.js src/lib/learnerOrder.test.js src/lib/classSession.test.js`
Expected: FAIL — `./lastTap.js` cannot be resolved; `orderRoster` and `canFlag` are not functions.

- [ ] **Step 4: Implement**

`parent/src/lib/lastTap.js`:

```js
// What a learner row says about the latest kiosk tap ({ kind, date, time } from shared/learnerTap.js).
import S from '../strings.js';
import { formatScanTime } from '../../../shared/dates.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayBefore = (yyyymmdd) => {
  const [y, m, d] = yyyymmdd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

// The right-hand label for a tap on an earlier day.
export function dayLabel(date, todayDate) {
  if (date === dayBefore(todayDate)) return S.tapYesterday;
  const [y, m, d] = date.split('-').map(Number);
  const label = `${MON[m - 1]} ${d}`;
  return String(y) === todayDate.slice(0, 4) ? label : `${label}, ${y}`;
}

const kindWord = (kind) => (kind === 'in' ? S.tapEntered : S.tapLeft);

// The preview text and right-hand label of a row on todayDate. inSchool: the tap is today's and an entrance.
export function tapLine(tap, todayDate, { none = S.tapNone } = {}) {
  if (!tap) return { text: none, when: '', inSchool: false };
  if (tap.date === todayDate) return { text: kindWord(tap.kind), when: formatScanTime(tap.time), inSchool: tap.kind === 'in' };
  return {
    text: S.tapEarlier.replace('{kind}', kindWord(tap.kind)).replace('{time}', formatScanTime(tap.time)),
    when: dayLabel(tap.date, todayDate),
    inSchool: false,
  };
}

const BADGES = { A: [S.badgeAbsent, 'alert'], L: [S.badgeLate, 'calm'], E: [S.badgeExcused, 'calm'] };
// The adviser's badge for one session: Flagged wins; Present and unrecorded show none.
export function statusBadge(row, session) {
  const status = row?.[session] || {};
  if (status.overrideActive) return { label: S.badgeFlagged, tone: 'alert' };
  const badge = BADGES[status.status];
  return badge ? { label: badge[0], tone: badge[1] } : null;
}

// The row's accessible name: "Dela Cruz, Juan S., in school, Entered 07:10 AM, Late".
export const rowLabel = ({ name, line, inSchool = false, badge = null, extra = [] }) => [
  name, inSchool && S.tapInSchool, [line.text, line.when].filter(Boolean).join(' '), badge?.label, ...extra,
].filter(Boolean).join(', ');
```

`parent/src/lib/learnerOrder.js` — add the import and the function (keep everything else):

```js
import { compareLearners } from '../../../shared/learnerTap.js';
```

```js
// The adviser's class as one A–Z list. Rows from an older server have no lastName, so their
// display name is split the same way as on Home.
export const orderRoster = (rows) => rows
  .map((row) => {
    const { last, first } = nameParts(row);
    return { row, key: { lastName: last, firstName: first, studentId: row.studentId } };
  })
  .sort((a, b) => compareLearners(a.key, b.key))
  .map((k) => k.row);
```

`parent/src/lib/classSession.js` — add `canFlag` after `enteredFor`, and use it in `groupRoster`:

```js
// The adviser can flag a learner who came through the gate, is not flagged, and is not marked absent.
export function canFlag(row, session) {
  const status = row?.[session] || {};
  return !status.overrideActive && Boolean(enteredFor(row, session)) && status.status !== 'A';
}

export function groupRoster(rows, session) {
  const groups = { inSchool: [], flagged: [], noEntry: [] };
  for (const row of rows) {
    if (row[session]?.overrideActive) groups.flagged.push(row);
    else if (canFlag(row, session)) groups.inSchool.push(row);
    else groups.noEntry.push(row);
  }
  return groups;
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run (repo root): `npm --prefix parent test -- src/lib/lastTap.test.js src/lib/learnerOrder.test.js src/lib/classSession.test.js src/lib/strings.test.js`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add parent/src/lib/lastTap.js parent/src/lib/lastTap.test.js parent/src/lib/learnerOrder.js parent/src/lib/learnerOrder.test.js parent/src/lib/classSession.js parent/src/lib/classSession.test.js parent/src/strings.js
git commit -m "feat(parent): row text for the latest tap, status badge, A-Z roster order" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Photo avatar that loads near the screen, four at a time

**Files:**
- Modify: `parent/src/lib/studentPhoto.js` (add `createLimiter`), `parent/src/lib/studentPhoto.test.js`
- Modify: `parent/src/hooks/useStudentPhoto.js`
- Create: `parent/src/hooks/useNearScreen.js`
- Create: `parent/src/components/LearnerAvatar.jsx`, `parent/src/components/LearnerAvatar.test.js`
- Modify: `parent/src/app.css` (`.learner-avatar` block and a new `.learner-avatar-img` rule)

**Interfaces:**
- Consumes: `createPhotoCache` (exists), `useStudentPhoto(studentId, version)` (exists; returns a data URL or `''`), `initials(name)` from `lib/format.js`.
- Produces:
  - `createLimiter(limit: number) => (task: () => any) => Promise` — runs at most `limit` tasks at once, in order.
  - `useNearScreen(ref | null, margin = '200px') => boolean`
  - `<LearnerAvatar name studentId version />` — `name` is the learner's display name (for initials), `version` the photo version (`undefined` = no photo). Renders `<span class="learner-avatar" aria-hidden="true">` with initials, or an `<img class="learner-avatar-img" alt="">` once the photo loaded.

- [ ] **Step 1: Write the failing tests**

Append to `parent/src/lib/studentPhoto.test.js` (add `createLimiter` to its import from `./studentPhoto.js`):

```js
describe('createLimiter', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  it('runs at most the limit at once, in order', async () => {
    const limit = createLimiter(2);
    let active = 0;
    let peak = 0;
    const started = [];
    const finish = [];
    const job = (n) => limit(() => new Promise((resolve) => {
      active += 1; peak = Math.max(peak, active); started.push(n);
      finish.push(() => { active -= 1; resolve(n); });
    }));
    const all = Promise.all([1, 2, 3, 4].map(job));
    await flush();
    expect(started).toEqual([1, 2]);
    finish.shift()();
    await flush();
    expect(started).toEqual([1, 2, 3]);
    while (finish.length) { finish.shift()(); await flush(); }
    expect(await all).toEqual([1, 2, 3, 4]);
    expect(peak).toBe(2);
  });
  it('frees the slot after a failure', async () => {
    const limit = createLimiter(1);
    await expect(limit(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    await expect(limit(() => 'ok')).resolves.toBe('ok');
  });
});
```

`parent/src/components/LearnerAvatar.test.js`:

```js
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LearnerAvatar from './LearnerAvatar.jsx';

vi.mock('../firebase.js', () => ({ auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

// A server render runs no effects: this is the first paint, before any photo request.
describe('LearnerAvatar', () => {
  it('shows initials first, hidden from screen readers', () => {
    const html = renderToStaticMarkup(createElement(LearnerAvatar, { name: 'Ana B. Cruz', studentId: 'S1', version: 5 }));
    expect(html).toBe('<span class="learner-avatar" aria-hidden="true">AC</span>');
  });
  it('shows initials when the learner has no photo', () => {
    const html = renderToStaticMarkup(createElement(LearnerAvatar, { name: 'Ben Dy', studentId: 'S2' }));
    expect(html).toContain('>BD<');
    expect(html).not.toContain('<img');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run (repo root): `npm --prefix parent test -- src/lib/studentPhoto.test.js src/components/LearnerAvatar.test.js`
Expected: FAIL — `createLimiter` is not a function; `./LearnerAvatar.jsx` cannot be resolved.

- [ ] **Step 3: Implement**

`parent/src/lib/studentPhoto.js` — add after `createPhotoCache`:

```js
// At most `limit` tasks running at once; the rest wait their turn in order. A task may return a value or a promise.
export function createLimiter(limit) {
  let running = 0;
  const waiting = [];
  const next = () => {
    if (running >= limit || !waiting.length) return;
    running += 1;
    const { task, resolve, reject } = waiting.shift();
    Promise.resolve().then(task).then(resolve, reject).finally(() => { running -= 1; next(); });
  };
  return (task) => new Promise((resolve, reject) => { waiting.push({ task, resolve, reject }); next(); });
}
```

`parent/src/hooks/useStudentPhoto.js` — import the limiter and route requests through it (replace the `import { createPhotoCache } …` line and the `const photos = …` line):

```js
import { createLimiter, createPhotoCache } from '../lib/studentPhoto.js';

// A class list can ask for many photos at once: at most four requests run together.
const limit = createLimiter(4);
const photos = createPhotoCache((studentId) => limit(() => callable('getStudentPhotoFn')({ studentId })).then((result) => result.data));
```

`parent/src/hooks/useNearScreen.js`:

```js
import { useEffect, useState } from 'react';

// True once the element has come within `margin` of the screen, and true from then on.
// No ref, no answer; without IntersectionObserver, true at once.
export function useNearScreen(ref, margin = '200px') {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref?.current;
    if (near || !element) return undefined;
    if (typeof IntersectionObserver !== 'function') { setNear(true); return undefined; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true);
    }, { rootMargin: margin });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, ref, margin]);
  return near;
}
```

`parent/src/components/LearnerAvatar.jsx`:

```jsx
import { useRef } from 'react';
import { initials } from '../lib/format.js';
import { useNearScreen } from '../hooks/useNearScreen.js';
import { useStudentPhoto } from '../hooks/useStudentPhoto.js';

// The learner's photo in the row's circle once it has loaded, else initials. Only a learner with a
// photo (version set) whose row is near the screen asks for it.
export default function LearnerAvatar({ name, studentId, version }) {
  const ref = useRef(null);
  const near = useNearScreen(version ? ref : null);
  const src = useStudentPhoto(studentId, near ? version : undefined);
  return (
    <span ref={ref} className="learner-avatar" aria-hidden="true">
      {src ? <img className="learner-avatar-img" src={src} alt="" /> : initials(name)}
    </span>
  );
}
```

`parent/src/app.css` — in the `.learner-avatar { … }` block add `overflow: hidden;` on the first line, so it reads:

```css
.learner-avatar {
  display: grid; place-items: center; flex: 0 0 auto; overflow: hidden;
  width: 46px; height: 46px; border-radius: 50%;
  background: var(--t-tint-strong);
  color: var(--t-primary-deep);
  font-size: 18px; font-weight: 600; letter-spacing: 0.01em;
}
.learner-avatar-img { display: block; width: 100%; height: 100%; object-fit: cover; }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run (repo root): `npm --prefix parent test -- src/lib/studentPhoto.test.js src/components/LearnerAvatar.test.js src/screens/History.test.js src/screens/school/PhotosSheet.test.js`
Expected: PASS (History and PhotosSheet also use `useStudentPhoto`).

- [ ] **Step 5: Commit**

```bash
git add parent/src/lib/studentPhoto.js parent/src/lib/studentPhoto.test.js parent/src/hooks/useStudentPhoto.js parent/src/hooks/useNearScreen.js parent/src/components/LearnerAvatar.jsx parent/src/components/LearnerAvatar.test.js parent/src/app.css
git commit -m "feat(parent): learner photo avatar, loaded near the screen four at a time" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Home row with the latest tap, blue dot and photo

**Files:**
- Create: `parent/src/components/HomeLearnerRow.jsx`, `parent/src/components/HomeLearnerRow.test.js`
- Modify: `parent/src/screens/Home.jsx` (remove the inner `LearnerRow`, import and use `HomeLearnerRow`)
- Modify: `parent/src/app.css` (replace the two `.learner-row-mark` rules with `.learner-row-dot`)

**Interfaces:**
- Consumes: `latestTap` (`shared/learnerTap.js`, Task 1); `tapLine`, `rowLabel` (`lib/lastTap.js`, Task 3); `LearnerAvatar` (Task 4); `listName` (`lib/learnerOrder.js`); `localDate` (`shared/dates.js`).
- Produces: `<HomeLearnerRow link data error navigate todayDate? />` (default export) — `todayDate` defaults to `localDate()`; tests pass it.

- [ ] **Step 1: Write the failing test** — `parent/src/components/HomeLearnerRow.test.js`

```js
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../strings.js';
import HomeLearnerRow from './HomeLearnerRow.jsx';

vi.mock('../firebase.js', () => ({ auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

const TODAY = '2026-12-04';
const link = { id: 'L1', studentId: 'S1', learnerName: 'Ana B. Cruz' };
const learner = (over = {}) => ({ displayName: 'Ana B. Cruz', formalName: 'CRUZ, ANA B.', sectionLabel: 'Grade 7 – Rizal', ...over });
const render = (props) => renderToStaticMarkup(createElement('ul', null, createElement(HomeLearnerRow, { link, data: learner(), navigate() {}, todayDate: TODAY, ...props })));

describe('HomeLearnerRow', () => {
  it('shows the formal name, today\'s entrance with its time, the section and the blue dot', () => {
    const html = render({ data: learner({ today: { date: TODAY, events: [{ kind: 'in', time: '07:10' }] } }) });
    expect(html).toContain('>Cruz, Ana B.<');
    expect(html).toContain('learner-row-dot');
    expect(html).toContain('>07:10 AM<');
    expect(html).toContain('>Entered · Grade 7 – Rizal<');
    expect(html).toContain('aria-label="Cruz, Ana B., in school, Entered 07:10 AM, Grade 7 – Rizal, View history"');
  });
  it('shows an earlier tap with the day when there is none today', () => {
    const html = render({ data: learner({ today: { date: '2026-12-03' }, recent: [{ kind: 'out', scannedDate: '2026-12-03', scannedTime: '16:32' }] }) });
    expect(html).toContain('>Last tap: Left, 04:32 PM · Grade 7 – Rizal<');
    expect(html).toContain('>Yesterday<');
    expect(html).not.toContain('learner-row-dot');
  });
  it('says No tap yet for a learner who never tapped', () => {
    const html = render({});
    expect(html).toContain('>No tap yet · Grade 7 – Rizal<');
    expect(html).not.toContain('learner-row-time');
  });
  it('shows no dot after an exit today', () => {
    const html = render({ data: learner({ today: { date: TODAY, events: [{ kind: 'in', time: '07:10' }, { kind: 'out', time: '16:02' }] } }) });
    expect(html).toContain('>Left · Grade 7 – Rizal<');
    expect(html).not.toContain('learner-row-dot');
  });
  it('keeps the ended-access row', () => {
    const html = render({ data: null, error: 'permission-denied' });
    expect(html).toContain(S.accessEnded);
    expect(html).not.toContain('<button');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run (repo root): `npm --prefix parent test -- src/components/HomeLearnerRow.test.js`
Expected: FAIL — `./HomeLearnerRow.jsx` cannot be resolved.

- [ ] **Step 3: Implement**

`parent/src/components/HomeLearnerRow.jsx`:

```jsx
import S from '../strings.js';
import Icon from './Icon.jsx';
import LearnerAvatar from './LearnerAvatar.jsx';
import { listName } from '../lib/learnerOrder.js';
import { tapLine, rowLabel } from '../lib/lastTap.js';
import { latestTap } from '../../../shared/learnerTap.js';
import { localDate } from '../../../shared/dates.js';

// A Messages-style row on Home: the learner's formal name and the latest kiosk tap's time (or day) on top,
// then the tap and the section as the muted preview. The blue dot means the learner entered and has not left today.
export default function HomeLearnerRow({ link, data, error, navigate, todayDate = localDate() }) {
  const name = listName(data, link.learnerName);
  const avatar = <LearnerAvatar name={data?.displayName || link.learnerName} studentId={link.studentId} version={error ? undefined : data?.photoUpdatedAt?.seconds} />;
  if (error === 'permission-denied') {
    return (
      <li className="learner-row">
        {avatar}
        <span className="learner-row-body">
          <span className="learner-row-top"><span className="learner-row-name">{name}</span></span>
          <span className="learner-row-preview learner-row-preview--warn">{S.accessEnded}</span>
        </span>
      </li>
    );
  }
  const line = tapLine(latestTap(data, todayDate), todayDate);
  return (
    <li>
      <button type="button" className="learner-row" onClick={() => navigate(`/learner/${link.studentId}`)}
        aria-label={rowLabel({ name, line, inSchool: line.inSchool, extra: [data?.sectionLabel, S.homeViewHistory] })}>
        {line.inSchool && <span className="learner-row-dot" aria-hidden="true" />}
        {avatar}
        <span className="learner-row-body">
          <span className="learner-row-top">
            <span className="learner-row-name">{name}</span>
            {line.when && <span className="learner-row-time">{line.when}</span>}
            <span className="learner-row-chevron" aria-hidden="true"><Icon name="chevron" size={16} /></span>
          </span>
          <span className="learner-row-preview">{[line.text, data?.sectionLabel].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    </li>
  );
}
```

`parent/src/screens/Home.jsx`:
- Delete the comment block and the whole `function LearnerRow(…) { … }` above `export default function Home`.
- Replace the imports `import Icon from '../components/Icon.jsx';`, `import { initials, latestScan } from '../lib/format.js';`, `import { orderLearners, listName } from '../lib/learnerOrder.js';` and `import { formatScanTime, localDate } from '../../../shared/dates.js';` with:

```jsx
import HomeLearnerRow from '../components/HomeLearnerRow.jsx';
import { orderLearners } from '../lib/learnerOrder.js';
```

- In the list, replace `<LearnerRow key={e.link.id} {...e} navigate={navigate} />` with `<HomeLearnerRow key={e.link.id} {...e} navigate={navigate} />`.
- Check nothing else in `Home.jsx` uses `Icon`, `initials`, `latestScan`, `listName`, `formatScanTime` or `localDate`: `grep -nE "Icon|initials|latestScan|listName|formatScanTime|localDate" parent/src/screens/Home.jsx` should print only the `HomeLearnerRow` lines. Keep any import that is still used.

`parent/src/app.css` — replace:

```css
.learner-row-mark { position: absolute; top: 50%; left: 7px; display: inline-flex; color: var(--t-present); transform: translateY(-50%); }
.learner-row-mark--out { color: var(--t-excused); }
```

with:

```css
/* In school now: the latest tap today is an entrance. Text in the row's label says the same. */
.learner-row-dot { position: absolute; top: 50%; left: 9px; width: 8px; height: 8px; border-radius: 50%; background: var(--t-primary); transform: translateY(-50%); }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run (repo root): `npm --prefix parent test -- src/components/HomeLearnerRow.test.js src/lib/format.test.js src/lib/learnerOrder.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add parent/src/components/HomeLearnerRow.jsx parent/src/components/HomeLearnerRow.test.js parent/src/screens/Home.jsx parent/src/app.css
git commit -m "feat(parent): Home rows show the latest kiosk tap, a blue in-school dot and photos" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Class tab as one A–Z list with the new row

**Files:**
- Modify: `parent/src/screens/school/ClassTab.jsx` (imports; roster section lines 248–255; select bar line 259; `RowGroup`, `flagReason`, `ClassRow` at the end of the file)
- Modify: `parent/src/screens/school/ClassTab.css`
- Test: `parent/src/screens/school/ClassTab.test.js` (new `describe` at the end)

**Interfaces:**
- Consumes: `gateTap` (Task 1); `tapLine`, `statusBadge`, `rowLabel` (Task 3); `orderRoster`, `listName` (`lib/learnerOrder.js`); `canFlag` (Task 3); `LearnerAvatar` (Task 4). Roster rows from Task 2: `formalName`, `lastName`, `firstName`, `lastTap` (today only), `photoUpdatedAt` (millis), `gate`, `am`/`pm`, `displayName`, `studentId`.
- Produces: named export `ClassRow({ row, session, date, todayDate, selecting, checked, onPick, onOpen, removalPending })`, where `onPick(mode: 'flag' | 'restore')` or `null` when the adviser cannot correct.

- [ ] **Step 1: Write the failing tests** — append to `parent/src/screens/school/ClassTab.test.js` and change its `import ClassTab from './ClassTab.jsx';` to `import ClassTab, { ClassRow } from './ClassTab.jsx';`

```js
describe('ClassRow', () => {
  const TODAY = '2026-12-04';
  const base = { studentId: 'S1', displayName: 'Ana B. Cruz', formalName: 'Cruz, Ana B.', lastName: 'Cruz', firstName: 'Ana', gate: { timeIn: '07:10' }, am: { status: 'L' }, pm: {}, lastTap: { kind: 'in', date: TODAY, time: '07:10' } };
  const render = (row, props = {}) => renderToStaticMarkup(createElement('ul', null, createElement(ClassRow, {
    row: { ...base, ...row }, session: 'am', date: TODAY, todayDate: TODAY, selecting: false, checked: false, onPick() {}, onOpen() {}, ...props,
  })));

  it('shows the formal name, today\'s tap, the dot, the badge and Flag', () => {
    const html = render({});
    expect(html).toContain('>Cruz, Ana B.<');
    expect(html).toContain('learner-row-dot');
    expect(html).toContain('>07:10 AM<');
    expect(html).toContain('>Entered<');
    expect(html).toContain('>Late<');
    expect(html).toContain('aria-label="Cruz, Ana B., in school, Entered 07:10 AM, Late"');
    expect(html).toContain(`>${S.classFlagAction}<`);
  });
  it('shows the previous tap and Absent for a learner who did not come', () => {
    const html = render({ gate: {}, am: { status: 'A' }, lastTap: { kind: 'out', date: '2026-12-03', time: '16:32' } });
    expect(html).toContain('>Last tap: Left, 04:32 PM<');
    expect(html).toContain('>Yesterday<');
    expect(html).toContain('class-chip class-chip--alert');
    expect(html).toContain('>Absent<');
    expect(html).not.toContain('learner-row-dot');
    expect(html).not.toContain(`>${S.classFlagAction}<`);
  });
  it('shows Flagged and Restore for a flagged learner, without the flag reason', () => {
    const html = render({ am: { status: 'A', overrideActive: true, reason: 'Not in class: clinic', actorName: 'T. Reyes' } });
    expect(html).toContain('>Flagged<');
    expect(html).toContain(`>${S.classRestoreAction}<`);
    expect(html).not.toContain('clinic');
    expect(html).not.toContain('T. Reyes');
  });
  it('says No tap yet for a learner who never tapped', () => {
    expect(render({ gate: {}, am: {}, lastTap: null })).toContain('>No tap yet<');
  });
  it('uses the gate times on a past day, without the dot', () => {
    const past = { date: '2026-12-01' };
    const left = render({ lastTap: undefined, gate: { timeIn: '07:10', timeOut: '16:00' }, am: { status: 'P' } }, past);
    expect(left).toContain('>Left<');
    expect(left).toContain('>04:00 PM<');
    const entered = render({ lastTap: undefined, gate: { timeIn: '07:10' }, am: { status: 'P' } }, past);
    expect(entered).toContain('>Entered<');
    expect(entered).not.toContain('learner-row-dot');
    expect(render({ lastTap: undefined, gate: {}, am: {} }, past)).toContain('>No tap that day<');
  });
  it('while selecting, ticks learners who can be flagged and dims the rest', () => {
    const pickable = render({}, { selecting: true, checked: true });
    expect(pickable).toContain('aria-pressed="true"');
    expect(pickable).toContain('class-check class-check--on');
    const dimmed = render({ gate: {}, am: { status: 'A' } }, { selecting: true });
    expect(dimmed).toContain('class-row--dim');
    expect(dimmed).not.toContain('<button');
  });
  it('offers no Flag or Restore when the adviser cannot correct', () => {
    const html = render({}, { onPick: null });
    expect(html).not.toContain(`>${S.classFlagAction}<`);
  });
  it('keeps the removal chip', () => {
    expect(render({}, { removalPending: true })).toContain(`>${S.removePending}<`);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run (repo root): `npm --prefix parent test -- src/screens/school/ClassTab.test.js`
Expected: FAIL — `ClassRow` is not exported (`createElement` with `undefined` type throws).

- [ ] **Step 3: Implement** — `parent/src/screens/school/ClassTab.jsx`

Imports: replace

```jsx
import { manilaDate, manilaTime, formatScanTime, formatDateLabel } from '../../../../shared/dates.js';
```
```jsx
import { groupRoster, enteredFor, sessionNow, hasTwoSessions, rosterSummary, runLimited, correctionInput, UNDO_REASON } from '../../lib/classSession.js';
import { initials } from '../../lib/format.js';
```

with

```jsx
import { manilaDate, manilaTime, formatDateLabel } from '../../../../shared/dates.js';
import { gateTap } from '../../../../shared/learnerTap.js';
import { groupRoster, canFlag, sessionNow, hasTwoSessions, rosterSummary, runLimited, correctionInput, UNDO_REASON } from '../../lib/classSession.js';
import { orderRoster, listName } from '../../lib/learnerOrder.js';
import { tapLine, statusBadge, rowLabel } from '../../lib/lastTap.js';
import LearnerAvatar from '../../components/LearnerAvatar.jsx';
```

Delete the `const STATUS = { P: 'Present', L: 'Late', E: 'Excused', A: 'Absent' };` line (no longer used).

After `const groups = useMemo(…)` add:

```jsx
  const rows = useMemo(() => orderRoster(roster?.rows || []), [roster]);
```

Replace the roster block (the `{roster && ( <> <RowGroup … /> … </> )}` lines) with:

```jsx
      {roster && (
        <>
          {(canCorrect || !groups.inSchool.length) && (
            <p className="class-note">{!groups.inSchool.length ? S.classHintNoEntry : selecting ? S.classHintSelect : S.classHintFlag}</p>
          )}
          {rows.length > 0 && (
            <ul className="learner-list class-list" aria-label={S.classLearnersLabel}>
              {rows.map((row) => (
                <ClassRow key={row.studentId} row={row} session={session} date={date} todayDate={today}
                  selecting={selecting} checked={selected.has(row.studentId)} removalPending={removalIds.has(row.studentId)}
                  onPick={canCorrect ? (mode) => pick(row, mode) : null} onOpen={() => open(row)} />
              ))}
            </ul>
          )}
        </>
      )}
```

In the select bar, replace `groups.inSchool.filter((r) => selected.has(r.studentId))` with `rows.filter((r) => selected.has(r.studentId) && canFlag(r, session))`.

Replace everything from `function RowGroup(` to the end of the file (`RowGroup`, `flagReason`, `ClassRow`) with:

```jsx
// One learner on the adviser's list: formal name, the latest kiosk tap (today) or that day's last gate time
// (past days), the session's badge, and a trailing Flag or Restore.
export function ClassRow({ row, session, date, todayDate, selecting, checked, onPick, onOpen, removalPending = false }) {
  const isToday = date === todayDate;
  const tap = isToday && row.lastTap !== undefined ? row.lastTap : gateTap(row.gate, date);
  const line = tapLine(tap, date, isToday ? {} : { none: S.tapNoneThatDay });
  const inSchool = isToday && line.inSchool;
  const badge = statusBadge(row, session);
  const name = listName(row);
  const action = !onPick ? null : row[session]?.overrideActive ? 'restore' : canFlag(row, session) ? 'flag' : null;
  const actionLabel = action === 'restore' ? S.classRestoreAction : S.classFlagAction;
  const pickable = selecting && action === 'flag';
  const body = (
    <>
      {inSchool && <span className="learner-row-dot" aria-hidden="true" />}
      {pickable
        ? <span className={`class-check${checked ? ' class-check--on' : ''}`} aria-hidden="true">{checked && <Icon name="check" size={18} strokeWidth={2.6} />}</span>
        : <LearnerAvatar name={row.displayName} studentId={row.studentId} version={row.photoUpdatedAt} />}
      <span className="learner-row-body">
        <span className="learner-row-top">
          <span className="learner-row-name">{name}</span>
          {removalPending && <span className="class-chip">{S.removePending}</span>}
          {line.when && <span className="learner-row-time">{line.when}</span>}
          {!selecting && <span className="learner-row-chevron" aria-hidden="true"><Icon name="chevron" size={16} /></span>}
        </span>
        <span className="class-row-sub">
          <span className="learner-row-preview">{line.text}</span>
          {badge && <span className={`class-chip${badge.tone === 'alert' ? ' class-chip--alert' : ''}`}>{badge.label}</span>}
        </span>
      </span>
    </>
  );
  const label = rowLabel({ name, line, inSchool, badge, extra: removalPending ? [S.removePending] : [] });
  // Selecting: only learners who can be flagged toggle; the rest are dimmed and inert.
  if (selecting) {
    if (pickable) return <li><button type="button" className="learner-row" aria-pressed={checked} aria-label={label} onClick={() => onPick('flag')}>{body}</button></li>;
    return <li><div className="learner-row class-row--dim">{body}</div></li>;
  }
  return (
    <li className="class-row">
      <button type="button" className="learner-row" aria-label={label} onClick={onOpen}>{body}</button>
      {action && <button type="button" className="class-link class-row-flag" onClick={() => onPick(action)} aria-label={`${actionLabel} ${name}`}>{actionLabel}</button>}
    </li>
  );
}
```

Then confirm nothing still uses what was removed: `grep -nE "RowGroup|flagReason|STATUS\[|formatScanTime|initials|enteredFor" parent/src/screens/school/ClassTab.jsx` prints nothing.

`parent/src/screens/school/ClassTab.css`:
- Delete the seven `.class-group…` lines and the `.class-count { … }` line (lines starting `.class-group {` through `.class-count {`), and the `.class-preview--flagged { … }` line.
- In the `:focus-visible` rule, remove `, .class-group > summary:focus-visible`; in the reduced-motion block, remove `, .class-group > summary::after`.
- Add after `.class-row-flag:focus-visible { … }`:

```css
.class-row-sub { display: flex; align-items: center; gap: 8px; min-width: 0; }
.class-row-sub > .learner-row-preview { flex: 1 1 auto; min-width: 0; -webkit-line-clamp: 1; }
.class-row--dim { opacity: 0.45; }
```

- Add after `.class-chip { … }` (line 36):

```css
.class-chip--alert { background: var(--t-feedback-bg); color: var(--t-feedback-ink); }
```

Check: `grep -n "class-group\|class-count\|class-preview--flagged" parent/src -r` prints nothing.

- [ ] **Step 4: Run the tests to verify they pass**

Run (repo root): `npm --prefix parent test -- src/screens/school/ClassTab.test.js`
Expected: PASS. Then the whole Parent suite: `npm --prefix parent test` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add parent/src/screens/school/ClassTab.jsx parent/src/screens/school/ClassTab.css parent/src/screens/school/ClassTab.test.js
git commit -m "feat(parent): Class tab as one A-Z list with the latest tap and status badges" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Full checks and browser check (controller)

**Files:** none changed unless a check fails.

- [ ] **Step 1: All unit suites**

Run (repo root): `npx vitest run shared/learnerTap.test.js`, then `npm --prefix parent test`, then `node scripts/syncShared.mjs && npm --prefix functions test`.
Expected: all pass.

- [ ] **Step 2: Parent build size**

Run (repo root): `npm --prefix parent run build` with the `VITE_*` values from the main checkout's `parent/.env` loaded into that process only (never print or copy them). Expected: build succeeds and the size check stays under 260 KB initial load (last release: 221.5 KB).

- [ ] **Step 3: Browser check on the emulator** (as in earlier Parent checks: demo project, App Check placeholder, alternate ports)

Seed one adviser class of about 12 learners with mixed names (`Dela Cruz`, `de la Cruz`, `Peña`, a `Jr.`), photos on some, and `learners/{id}` summaries covering: entered today, left today, tapped yesterday, tapped last week, tapped last year, never tapped; marks A/L/E and one flagged. Link two of them to a parent account.

At 375 px and 320 px, light and dark, check:
- Class tab: one list, A–Z by last name; names read `Last, First M.`; subtitle and right-hand time/day as in the Global Constraints; blue dot only on entered-today rows; badges and their colors; Select ticks only flaggable learners and dims the rest; Flag/Restore links; removal chip; past day shows gate times and no dot.
- Home: boys then girls; same subtitle rules with the section; dot; photos.
- Photos: network panel shows photo calls only for rows near the screen and never more than 4 in flight; initials until loaded.
- Long names ellipsize on one line; nothing overlaps at 320 px.

- [ ] **Step 4: Record results** in the PR description (what was checked, at which widths and themes).
