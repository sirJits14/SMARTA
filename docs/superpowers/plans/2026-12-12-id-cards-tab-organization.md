# ID Cards Tab Organization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reorganize the SIMS ID Cards page into two groups (Official QR ID, Temporary pass) with one tab per step and a waiting count on each, so approving and printing never share a table.

**Architecture:** A new pure module, `src/lib/idCardTabs.js`, decides which groups and tabs each role gets, which tab opens, and the counts. `IDCardsPage.jsx` draws a group switch (administrators only) and the step tabs from it, and keeps the two waiting lists (temporary pass requests, QR reprint requests) that feed the counts and the tabs. The 293-line `PassRequestsTab.jsx` splits into To approve, To print and Request history tabs that share one request table; the QR requests tab gains Select all and a separate Request history tab. No server, rules or Parent App change.

**Tech Stack:** React 19 + Vite (SIMS root app), plain JS in `shared/`, Vitest with `renderToStaticMarkup` (no DOM, effects do not run), a synthetic Vite browser preview under `tests/browser/`.

Spec: `docs/superpowers/specs/2026-12-12-id-cards-tab-organization-design.md`.

## Global Constraints

- SIMS only. No change to `functions/`, `firestore.rules`, indexes or `parent/`. No new dependencies. Never run `npm install` in this worktree (`node_modules` is a junction to the main checkout).
- Groups, in order: `Official QR ID` (administrators only), `Temporary pass` (administrators, Grade Level Coordinators for their grades, Logistic Operators).
- Official QR ID tabs, in order: `Reprint requests`, `New learners`, `Saved batch`, `Print by section`, `Request history`.
- Temporary pass tabs, in order: `To approve`, `To print`, `Print by section`, `Request history`. Logistic Operators do not get `To approve`.
- Tab keys: `qr-requests`, `qr-new`, `qr-batch`, `qr-section`, `qr-history`, `pass-approve`, `pass-print`, `pass-section`, `pass-history`, stored under `sims.idCards.tab`. Old keys: `section` → `qr-section`, `queue` → `qr-batch`, `qr` → `qr-requests`, `approved` → `qr-new`, `temp` → `pass-section`, `requests` → `pass-approve` (approvers) or `pass-print`.
- Counts: shown only above zero, as `Label · n`; `n+` when the list was cut at 200; nothing when the list failed to load (never `0`).
- The waiting QR reprint list loads **only for administrators** (`listQrReprintRequestsFn` is an administrator-only call).
- Only adviser-print (`method: 'self'`) requests are approved. A request without `method` is an office request.
- Copy, exactly:
  - To approve line: `Advisers print these passes themselves after you approve them.`
  - To print line: `The office prints these. Mark them as printed once the passes are out.`
  - Reprint requests line: `Adding a learner to the Saved batch approves the request. Printing the batch closes it and tells the adviser.`
  - New learners line: `New learners whose add request was approved. They need their first card.`
  - Bulk add result: `{n} added to the Saved batch.` and `Not added: {name} — {reason}`.
  - Pass history filters: `Approved: adviser can print`, `Printed`, `Declined`. QR history filters: `Approved: in Saved batch`, `Printed`, `Declined`.
  - Print by section labels: `In To approve`, `In To print`.
- Work on branch `claude/id-tab-organization-098bfd`. Commit with `git -c gc.auto=0 -c maintenance.auto=false commit` (OneDrive locks make Git's auto cleanup prompt forever) and end every message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push.
- Never kill processes by name; stop only a process you started, by its id.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `src/lib/idCardTabs.js` | create | Groups and tabs per role, old tab keys, landing tab, split of waiting pass requests, count labels |
| `src/pages/idCards/useRequestList.js` | create | A request list callable as React state, newest load wins |
| `src/pages/idCards/RequestParts.jsx` | create | Request date, loading/error/empty states, status filter, "first 200" note |
| `src/pages/idCards/PassRequestTable.jsx` | create | Pass request table, Decline dialog, reason and blocker texts, `requestTargets` |
| `src/pages/idCards/PassApproveTab.jsx` | create | Temporary pass › To approve |
| `src/pages/idCards/PassPrintTab.jsx` | create | Temporary pass › To print |
| `src/pages/idCards/PassHistoryTab.jsx` | create | Temporary pass › Request history |
| `src/pages/idCards/QrHistoryTab.jsx` | create | Official QR ID › Request history |
| `src/pages/idCards/QrRequestsTab.jsx` | modify | Reprint requests: Select all, bulk add, "Approved: needs action" |
| `src/pages/idCards/ApprovePasses.jsx` | modify | Becomes the To approve header (Select all, Approve) |
| `src/pages/idCards/PassPrintParts.jsx` | modify | `PrincipalMissing` shared by To approve and the print tabs |
| `src/pages/idCards/TempPassesTab.jsx`, `RecentlyApprovedTab.jsx`, `src/lib/idCardBatchLog.js` | modify | Wording only |
| `src/pages/IDCardsPage.jsx` | modify | Group switch, step tabs, counts, request switch placement |
| `src/pages/idCards/PassRequestsTab.jsx` (+ test) | delete | Replaced by the three pass tabs |
| `src/lib/idCardQueue.js` | modify | Remove `approvedTabLabel` |
| `tests/browser/id-cards.*` | create | Synthetic preview of the real page for the browser check |
| `docs/releases/2026-12-12-id-cards-tabs/README.md` | create | Release checklist |

---

### Task 1: Tab rules

**Files:**
- Create: `src/lib/idCardTabs.js`
- Test: `src/lib/idCardTabs.test.js`

**Interfaces:**
- Consumes: `isAdmin(me)` from `src/lib/access.js`; `canApprovePasses(me)`, `canManagePasses(me)` from `shared/tempPass.js`; `isSelfPrint(request)` from `shared/tempPassRequests.js`.
- Produces:
  - `idCardGroups(me)` → `[{ key: 'qr' | 'pass', label, tabs: [{ key, label, count? }] }]`, where `count` is one of `'qrWaiting' | 'newLearners' | 'toApprove' | 'toPrint'`.
  - `waitingLists(me)` → `{ passes: boolean, qr: boolean }`.
  - `tabKeys(groups)` → `string[]`; `groupOf(groups, key)` → group or `null`.
  - `legacyTabKey(saved, me)` → `string`; `landingTab(saved, me)` → tab key or `''`.
  - `splitWaiting(requests = [])` → `{ toApprove, toPrint }`.
  - `countText(count, truncated = false, failed = false)` → `string`; `countLabel(label, count, truncated = false, failed = false)` → `string`.
  - `groupCount(group, counts)` → `{ count, truncated }`, with `counts: { [countKey]: { count, truncated?, failed? } }`.

- [ ] **Step 1: Point the worktree at the main checkout's packages and check the baseline**

Run in PowerShell from the worktree root:

```powershell
$main = 'C:\Users\jitsb\OneDrive - Department of Education\Desktop\APPS\bnhs-sims'
$item = Get-Item node_modules -ErrorAction SilentlyContinue
if ($item -and $item.LinkType -ne 'Junction') { cmd /c rmdir /s /q node_modules }
if (-not (Test-Path node_modules)) { New-Item -ItemType Junction -Path node_modules -Target "$main\node_modules" | Out-Null }
npx vitest run src/pages/idCards src/lib
```

Expected: every test passes. (Only the root `node_modules` is needed; this plan never touches `functions/` or `parent/`.)

- [ ] **Step 2: Write the failing test**

Create `src/lib/idCardTabs.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { countLabel, countText, groupCount, groupOf, idCardGroups, landingTab, legacyTabKey, splitWaiting, tabKeys, waitingLists } from './idCardTabs.js';

const admin = { role: 'admin' };
const glc = { role: 'glc', gradeLevel: 8 };
const logistic = { role: 'logistic' };
const academic = { role: 'jhs_coord' };
const shape = (me) => idCardGroups(me).map((g) => [g.label, g.tabs.map((t) => t.label)]);

describe('idCardGroups', () => {
  it('gives administrators both groups, Official QR ID first', () => {
    expect(shape(admin)).toEqual([
      ['Official QR ID', ['Reprint requests', 'New learners', 'Saved batch', 'Print by section', 'Request history']],
      ['Temporary pass', ['To approve', 'To print', 'Print by section', 'Request history']],
    ]);
  });
  it('gives a grade level coordinator the temporary pass group only, with To approve', () => {
    expect(shape(glc)).toEqual([['Temporary pass', ['To approve', 'To print', 'Print by section', 'Request history']]]);
  });
  it('gives a logistic operator the temporary pass group without To approve', () => {
    expect(shape(logistic)).toEqual([['Temporary pass', ['To print', 'Print by section', 'Request history']]]);
  });
  it('gives a coordinator with no grade, and an academic coordinator, nothing', () => {
    expect(idCardGroups({ role: 'glc' })).toEqual([]);
    expect(idCardGroups(academic)).toEqual([]);
  });
});

describe('waitingLists', () => {
  it('loads the QR reprint list for administrators only', () => {
    expect(waitingLists(admin)).toEqual({ passes: true, qr: true });
    expect(waitingLists(glc)).toEqual({ passes: true, qr: false });
    expect(waitingLists(logistic)).toEqual({ passes: true, qr: false });
    expect(waitingLists(academic)).toEqual({ passes: false, qr: false });
  });
});

describe('legacyTabKey and landingTab', () => {
  it('maps every tab key saved before the change', () => {
    expect(['section', 'queue', 'qr', 'approved', 'temp'].map((k) => legacyTabKey(k, admin)))
      .toEqual(['qr-section', 'qr-batch', 'qr-requests', 'qr-new', 'pass-section']);
    expect(legacyTabKey('requests', admin)).toBe('pass-approve');
    expect(legacyTabKey('requests', glc)).toBe('pass-approve');
    expect(legacyTabKey('requests', logistic)).toBe('pass-print');
    expect(legacyTabKey('pass-history', admin)).toBe('pass-history');
  });
  it('opens the saved tab when the role has it', () => {
    expect(landingTab('qr-batch', admin)).toBe('qr-batch');
    expect(landingTab('qr', admin)).toBe('qr-requests');
    expect(landingTab('pass-history', logistic)).toBe('pass-history');
  });
  it('otherwise opens To approve, or To print for a logistic operator', () => {
    expect(landingTab('', admin)).toBe('pass-approve');
    expect(landingTab('qr-batch', glc)).toBe('pass-approve');
    expect(landingTab('pass-approve', logistic)).toBe('pass-print');
    expect(landingTab('nonsense', logistic)).toBe('pass-print');
    expect(landingTab('', academic)).toBe('');
  });
});

describe('groupOf and tabKeys', () => {
  it('finds the group a tab belongs to', () => {
    const groups = idCardGroups(admin);
    expect(tabKeys(groups)).toHaveLength(9);
    expect(groupOf(groups, 'qr-new').key).toBe('qr');
    expect(groupOf(groups, 'pass-print').key).toBe('pass');
    expect(groupOf(groups, 'missing')).toBe(null);
  });
});

describe('splitWaiting', () => {
  it('sends adviser-print requests to To approve and the rest to To print', () => {
    const rows = [{ id: '1', method: 'self' }, { id: '2', method: 'office' }, { id: '3' }, { id: '4', method: 'self', blocker: 'inactive' }];
    const { toApprove, toPrint } = splitWaiting(rows);
    expect(toApprove.map((r) => r.id)).toEqual(['1', '4']);
    expect(toPrint.map((r) => r.id)).toEqual(['2', '3']);
    expect(splitWaiting()).toEqual({ toApprove: [], toPrint: [] });
  });
});

describe('counts', () => {
  it('shows a count only above zero, with + for a cut list, and nothing when it failed', () => {
    expect(countText(0)).toBe('');
    expect(countText(7)).toBe('7');
    expect(countText(200, true)).toBe('200+');
    expect(countText(5, false, true)).toBe('');
    expect(countLabel('To print', 7)).toBe('To print · 7');
    expect(countLabel('To print', 37, true)).toBe('To print · 37+');
    expect(countLabel('To print', 0)).toBe('To print');
    expect(countLabel('To print', 4, false, true)).toBe('To print');
  });
  it('adds up a group from the counts that loaded', () => {
    const [qr, pass] = idCardGroups(admin);
    const counts = { qrWaiting: { count: 3 }, newLearners: { count: 2 }, toApprove: { count: 5, truncated: true }, toPrint: { count: 4, failed: true } };
    expect(groupCount(qr, counts)).toEqual({ count: 5, truncated: false });
    expect(groupCount(pass, counts)).toEqual({ count: 5, truncated: true });
    expect(groupCount(pass, {})).toEqual({ count: 0, truncated: false });
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/lib/idCardTabs.test.js`
Expected: FAIL, because `./idCardTabs.js` does not exist.

- [ ] **Step 4: Write the module**

Create `src/lib/idCardTabs.js`:

```js
import { isAdmin } from './access.js';
import { canApprovePasses, canManagePasses } from '../../shared/tempPass.js';
import { isSelfPrint } from '../../shared/tempPassRequests.js';

// The ID Cards page (spec 2026-12-12): two groups, one tab per step of the work. `count` names the
// entry of the page's counts that the tab shows.
const QR_TABS = [
  { key: 'qr-requests', label: 'Reprint requests', count: 'qrWaiting' },
  { key: 'qr-new', label: 'New learners', count: 'newLearners' },
  { key: 'qr-batch', label: 'Saved batch' },
  { key: 'qr-section', label: 'Print by section' },
  { key: 'qr-history', label: 'Request history' },
];
const PASS_TABS = [
  { key: 'pass-approve', label: 'To approve', count: 'toApprove' },
  { key: 'pass-print', label: 'To print', count: 'toPrint' },
  { key: 'pass-section', label: 'Print by section' },
  { key: 'pass-history', label: 'Request history' },
];

// Official QR cards are for administrators; temporary passes for everyone who handles them.
// Logistic operators print at the office but never approve, so they have no To approve.
export function idCardGroups(me) {
  const groups = [];
  if (isAdmin(me)) groups.push({ key: 'qr', label: 'Official QR ID', tabs: QR_TABS });
  if (canManagePasses(me)) {
    groups.push({ key: 'pass', label: 'Temporary pass',
      tabs: canApprovePasses(me) ? PASS_TABS : PASS_TABS.filter((t) => t.key !== 'pass-approve') });
  }
  return groups;
}

// Which waiting lists the page loads. The server lists QR reprint requests for administrators only.
export const waitingLists = (me) => ({ passes: canManagePasses(me), qr: isAdmin(me) });

export const tabKeys = (groups) => groups.flatMap((g) => g.tabs.map((t) => t.key));
export const groupOf = (groups, key) => groups.find((g) => g.tabs.some((t) => t.key === key)) ?? null;

// Tab keys a browser saved before the change.
const LEGACY = { section: 'qr-section', queue: 'qr-batch', qr: 'qr-requests', approved: 'qr-new', temp: 'pass-section' };
export function legacyTabKey(saved, me) {
  if (saved === 'requests') return canApprovePasses(me) ? 'pass-approve' : 'pass-print';
  return LEGACY[saved] ?? saved;
}

// The saved tab when the role has it; otherwise To approve, or To print for a logistic operator.
// '' when the role has no tabs. (Counts arrive after the page opens, so the page never jumps to them.)
export function landingTab(saved, me) {
  const keys = tabKeys(idCardGroups(me));
  const key = legacyTabKey(saved, me);
  if (keys.includes(key)) return key;
  return ['pass-approve', 'pass-print'].find((k) => keys.includes(k)) ?? keys[0] ?? '';
}

// Waiting pass requests by who prints them: the adviser (To approve) or the office (To print).
// A request without a method is an office one.
export function splitWaiting(requests = []) {
  const toApprove = [];
  const toPrint = [];
  for (const r of requests) (isSelfPrint(r) ? toApprove : toPrint).push(r);
  return { toApprove, toPrint };
}

// A count shows only above zero; `+` when the list was cut at 200; nothing when it failed to load.
export function countText(count, truncated = false, failed = false) {
  if (failed || !(count > 0)) return '';
  return `${count}${truncated ? '+' : ''}`;
}
export function countLabel(label, count, truncated = false, failed = false) {
  const text = countText(count, truncated, failed);
  return text ? `${label} · ${text}` : label;
}

// A group's total, from the counts of its tabs that loaded.
// counts: { [tab.count]: { count, truncated?, failed? } }.
export function groupCount(group, counts) {
  let count = 0;
  let truncated = false;
  for (const tab of group.tabs) {
    const entry = tab.count ? counts[tab.count] : null;
    if (!entry || entry.failed) continue;
    count += entry.count ?? 0;
    truncated = truncated || !!entry.truncated;
  }
  return { count, truncated };
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/lib/idCardTabs.test.js`
Expected: PASS (12 tests).

- [ ] **Step 6: Commit**

```bash
git add src/lib/idCardTabs.js src/lib/idCardTabs.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): tab rules for the reorganized ID Cards page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Shared request parts

Moves what every request tab shares out of `PassRequestsTab.jsx`, which keeps working on the moved pieces until Task 9 deletes it.

**Files:**
- Create: `src/pages/idCards/useRequestList.js`, `src/pages/idCards/RequestParts.jsx`, `src/pages/idCards/PassRequestTable.jsx`
- Test: `src/pages/idCards/RequestParts.test.js`, `src/pages/idCards/PassRequestTable.test.js`
- Modify: `src/pages/idCards/PassRequestsTab.jsx`, `src/pages/idCards/PassRequestsTab.test.js`

**Interfaces:**
- Consumes: `declineTempPassRequest(requestId, reason)` from `src/data/tempPasses.js`; `Badge`, `Btn`, `Card`, `EmptyState`, `Field`, `Modal` from `src/components/ui.jsx`.
- Produces:
  - `useRequestList(load, status, enabled = true)` → `{ status, requests, truncated, loading, error, reload }`; `reload()` resolves to the fresh requests, or `null` when it failed or was overtaken. `load` must be a module-level function (`listTempPassRequests`, `listQrReprintRequests`).
  - `requestDate(ms)` → e.g. `'Dec 4, 2026'`.
  - `<RequestListState list empty={[title, hint]}>{table}</RequestListState>`, where `list` is `{ requests, loading, error, reload }`.
  - `<StatusFilter filters={[[key, label]]} value onChange disabled? />`; `<TruncatedNote list />`.
  - `REASON_LABELS`, `BLOCKER_TEXT`, `blockerText(request)`, `requestTargets(requests, { studentsById, enrolled, sectionsById })`, `callableMessage(error, fallback)`.
  - `<DeclineDialog request name onClose onDeclined onRefused />`.
  - `<PassRequestTable rows nameOf tick? flags? onDecline? canDecline? status? disabled? label? />` with `tick: { verb, checked(r), enabled(r), onToggle(id) }` and `status: { label, tone }`.

- [ ] **Step 1: Write the failing tests**

Create `src/pages/idCards/RequestParts.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RequestListState, StatusFilter, TruncatedNote, requestDate } from './RequestParts.jsx';

const h = React.createElement;
const list = (over = {}) => ({ requests: [{ id: '1' }], truncated: false, loading: false, error: null, reload() {}, ...over });
const state = (over) => renderToStaticMarkup(h(RequestListState, { list: list(over), empty: ['Nothing here', 'Rows appear here.'] }, h('table', null, 'TABLE')));

describe('request parts', () => {
  it('writes the request date as the Philippines does', () => {
    expect(requestDate(Date.UTC(2026, 11, 4, 4))).toBe('Dec 4, 2026');
  });
  it('shows the table, the empty state, loading or the error', () => {
    expect(state()).toContain('TABLE');
    const empty = state({ requests: [] });
    expect(empty).toContain('Nothing here');
    expect(empty).toContain('Rows appear here.');
    expect(empty).not.toContain('TABLE');
    expect(state({ requests: [], loading: true })).toContain('Loading requests…');
    // Rows already shown stay while a reload runs.
    expect(state({ loading: true })).toContain('TABLE');
    const failed = state({ error: new Error('x') });
    expect(failed).toContain('Could not load the requests. Please try again.');
    expect(failed).toContain('>Try again</button>');
  });
  it('says when only the first 200 are shown', () => {
    expect(renderToStaticMarkup(h(TruncatedNote, { list: list() }))).toBe('');
    expect(renderToStaticMarkup(h(TruncatedNote, { list: list({ truncated: true }) }))).toContain('Only the first 200 requests are shown.');
  });
  it('marks the chosen status', () => {
    const html = renderToStaticMarkup(h(StatusFilter, { filters: [['printed', 'Printed'], ['declined', 'Declined']], value: 'declined', onChange() {} }));
    expect(html).toContain('aria-label="Show requests"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Declined</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Printed</);
  });
});
```

Create `src/pages/idCards/PassRequestTable.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ declineTempPassRequest: vi.fn() }));

import { PassRequestTable, blockerText, requestTargets } from './PassRequestTable.jsx';

const h = React.createElement;
const r = (id, over = {}) => ({ id, studentId: `s${id}`, displayName: `Learner ${id}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: '', requestedByName: 'Ava Adviser', createdAt: Date.UTC(2026, 11, 4, 4), hasPhoto: true, blocker: null, ...over });
const nameOf = (x) => x.displayName.toUpperCase();
const table = (props) => renderToStaticMarkup(h(PassRequestTable, { rows: [r('1')], nameOf, ...props }));

describe('PassRequestTable', () => {
  it('shows the learner, reason, adviser with the request date, note and photo', () => {
    const html = table({ rows: [r('1', { note: 'Fell in the river' }), r('2', { hasPhoto: false, reason: 'new' })] });
    for (const header of ['Name', 'LRN', 'Section', 'Reason', 'Requested by', 'Note', 'Photo']) expect(html).toContain(`>${header}</th>`);
    expect(html).toContain('LEARNER 1');
    expect(html).toContain('Grade 8 - Rizal');
    expect(html).toContain('>Lost<');
    expect(html).toContain('>New pass<');
    expect(html).toContain('Ava Adviser');
    expect(html).toContain('Dec 4, 2026');
    expect(html).toContain('Fell in the river');
    expect(html).toContain('>Yes<');
    expect(html).toContain('>No photo<');
    expect(html).not.toContain('<input');
    expect(html).not.toContain('Decline');
  });
  it('names the tick box after what it does and holds the rows it cannot take', () => {
    const html = table({ rows: [r('1'), r('2', { blocker: 'inactive' })],
      tick: { verb: 'Approve', checked: (x) => x.id === '1', enabled: (x) => !x.blocker, onToggle() {} } });
    expect(html).toMatch(/<input[^>]*aria-label="Approve LEARNER 1"[^>]*checked=""/);
    expect(html).toMatch(/<input[^>]*aria-label="Approve LEARNER 2"[^>]*disabled=""/);
    expect(table({ tick: { verb: 'Approve', checked: () => false, enabled: () => true, onToggle() {} }, disabled: true }))
      .toMatch(/<input[^>]*disabled=""/);
  });
  it('shows the flags under the name and Decline where allowed', () => {
    const html = table({ rows: [r('1'), r('2')], flags: (x) => (x.id === '1' ? h('span', null, 'FLAG') : null),
      onDecline() {}, canDecline: (x) => x.id === '2' });
    expect(html).toMatch(/LEARNER 1<div[^>]*><span>FLAG<\/span><\/div>/);
    expect(html).toContain('aria-label="Decline the request for LEARNER 2"');
    expect(html).not.toContain('aria-label="Decline the request for LEARNER 1"');
  });
  it('shows a status column in place of the photo in history', () => {
    const html = table({ status: { label: 'Printed', tone: 'success' } });
    expect(html).toContain('>Status</th>');
    expect(html).not.toContain('>Photo</th>');
    expect(html).toContain('>Printed<');
  });
  it('explains why a request can no longer be met', () => {
    expect(blockerText({ blocker: 'official-printed' })).toBe('Official ID already issued');
    expect(blockerText({ blocker: 'something-new' })).toBe('Can no longer be met');
  });
});

describe('requestTargets', () => {
  const schoolYear = '2026-2027';
  const sections = [{ id: 'g8', gradeLevel: 8, name: 'Rizal', schoolYear }, { id: 'g11', gradeLevel: 11, name: 'Luna', strand: 'STEM', schoolYear }];
  const students = [{ id: 's1', lastName: 'Abad' }, { id: 's4', lastName: 'Diaz' }];
  const enrollments = [{ studentId: 's1', sectionId: 'g8' }, { studentId: 's4', sectionId: 'g11' }];
  it('prints each request for its learner, in the learner’s current section', () => {
    const studentsById = new Map(students.map((s) => [s.id, s]));
    const enrolled = new Map(enrollments.map((e) => [e.studentId, e]));
    const sectionsById = new Map(sections.map((s) => [s.id, s]));
    expect(requestTargets([{ id: 'r1', studentId: 's1', sectionId: 'g11' }, { id: 'r4', studentId: 's4', sectionId: 'g11' }], { studentsById, enrolled, sectionsById })).toEqual([
      { studentId: 's1', requestId: 'r1', student: students[0], section: sections[0] },
      { studentId: 's4', requestId: 'r4', student: students[1], section: sections[1] },
    ]);
  });
  it('leaves out a request whose learner or section is not loaded here', () => {
    expect(requestTargets([{ id: 'r1', studentId: 's1' }, { id: 'r2', studentId: 's2' }],
      { studentsById: new Map([['s1', students[0]]]), enrolled: new Map(), sectionsById: new Map() })).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pages/idCards/RequestParts.test.js src/pages/idCards/PassRequestTable.test.js`
Expected: FAIL, because the two modules do not exist.

- [ ] **Step 3: Write the list hook**

Create `src/pages/idCards/useRequestList.js` (the body of today's `usePassRequestList`, with the loader as a parameter):

```js
import { useCallback, useEffect, useRef, useState } from 'react';

// load(status) as state: { status, requests, truncated, loading, error, reload }. load is a module-level
// list call (listTempPassRequests, listQrReprintRequests), so it never changes between renders.
// A reload that is overtaken by a newer one (or a newer status) is ignored, so a slow answer never
// replaces a newer list. reload resolves to the fresh requests, or null when the load failed or was overtaken.
export function useRequestList(load, status, enabled = true) {
  const [state, setState] = useState({ status, requests: [], truncated: false, loading: enabled, error: null });
  const ticket = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++ticket.current;
    setState((s) => ({ ...(s.status === status ? s : { requests: [], truncated: false }), status, loading: true, error: null }));
    try {
      const result = await load(status);
      if (mine !== ticket.current) return null;
      const requests = result?.requests ?? [];
      setState({ status, requests, truncated: !!result?.truncated, loading: false, error: null });
      return requests;
    } catch (error) {
      if (mine === ticket.current) setState((s) => ({ ...s, loading: false, error }));
      return null;
    }
  }, [load, status]);
  useEffect(() => {
    if (!enabled) { ticket.current += 1; return; }
    reload();
  }, [enabled, reload]);
  // Rows of another status are never shown while the new ones load.
  const current = state.status === status ? state : { status, requests: [], truncated: false, loading: enabled, error: null };
  return { ...current, reload };
}
```

- [ ] **Step 4: Write the shared parts**

Create `src/pages/idCards/RequestParts.jsx`:

```jsx
import { Btn, Card, EmptyState } from '../../components/ui.jsx';
import { T } from '../../styles.js';

// Parts every request tab shares (spec 2026-12-12).
export const requestDate = (ms) => new Date(ms).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });

// The error, loading and empty states of a request list; otherwise the table (children) in a card.
// list: { requests, loading, error, reload }. empty: [title, hint].
export function RequestListState({ list, empty, children }) {
  if (list.error) {
    return (
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <p role="alert" className="sims-feedback">Could not load the requests. Please try again.</p>
        <Btn onClick={() => list.reload?.()}>Try again</Btn>
      </Card>
    );
  }
  if (list.loading && list.requests.length === 0) {
    return (
      <div className="sims-loading" role="status"><span className="sims-sr-only">Loading requests…</span>
        <div className="sims-skeleton" aria-hidden="true"><span /><span /><span /></div></div>
    );
  }
  if (list.requests.length === 0) return <Card style={{ padding: 20, marginBottom: 16 }}><EmptyState title={empty[0]} hint={empty[1]} /></Card>;
  return <Card style={{ marginBottom: 16 }}>{children}</Card>;
}

// filters: [[key, label]].
export function StatusFilter({ filters, value, onChange, disabled = false }) {
  return (
    <div role="group" aria-label="Show requests" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {filters.map(([key, label]) => (
        <Btn key={key} variant={value === key ? 'solid' : 'ghost'} aria-pressed={value === key} disabled={disabled}
          onClick={() => onChange(key)}>{label}</Btn>
      ))}
    </div>
  );
}

export function TruncatedNote({ list }) {
  if (!list?.truncated) return null;
  return <p style={{ margin: '10px 0 0', fontSize: 13, color: T.inkMuted }}>Only the first 200 requests are shown.</p>;
}
```

Create `src/pages/idCards/PassRequestTable.jsx`:

```jsx
import { useRef, useState } from 'react';
import { Badge, Btn, Field, Modal } from '../../components/ui.jsx';
import { declineTempPassRequest } from '../../data/tempPasses.js';
import { DECLINE_REASON_MAX } from '../../../shared/tempPassRequests.js';
import { S, T } from '../../styles.js';
import { requestDate } from './RequestParts.jsx';

// What the temporary pass request tabs share (spec 2026-11-27 requests, 2026-12-12 tabs).
export const REASON_LABELS = { new: 'New pass', lost: 'Lost', damaged: 'Damaged' };
export const BLOCKER_TEXT = {
  'not-in-class': 'No longer enrolled in the requested class',
  inactive: 'Learner is not active',
  'no-lrn': 'No LRN on record',
  'official-printed': 'Official ID already issued',
};
export const blockerText = (request) => BLOCKER_TEXT[request.blocker] ?? 'Can no longer be met';

// Each request prints for its learner, with the learner's current section (the one the pass is placed
// in). A request whose learner or section is not loaded here cannot be prepared from this page.
export function requestTargets(requests, { studentsById, enrolled, sectionsById }) {
  return requests.flatMap((request) => {
    const student = studentsById.get(request.studentId);
    const section = sectionsById.get(enrolled.get(request.studentId)?.sectionId);
    return student && section ? [{ studentId: request.studentId, requestId: request.id, student, section }] : [];
  });
}

export const callableMessage = (error, fallback) => (String(error?.code ?? '').startsWith('functions/') && error.code !== 'functions/internal' && error.message
  ? error.message : fallback);

export function DeclineDialog({ request, name, onClose, onDeclined, onRefused }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submit = async (event) => {
    event.preventDefault();
    if (lock.current) return;
    const text = reason.trim();
    if (!text) { setError('Tell the adviser why the request is declined.'); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      await declineTempPassRequest(request.id, text);
      onDeclined();
    } catch (failure) {
      setError(callableMessage(failure, 'The request could not be declined. Please try again.'));
      onRefused();
    } finally { lock.current = false; setBusy(false); }
  };
  return (
    <Modal title="Decline request?" onClose={onClose} dismissible={!busy}>
      <form onSubmit={submit} noValidate>
        <p className="sims-dialog-body">{`Request for ${name}. The adviser sees this reason in the Parent App.`}</p>
        <Field label="Reason" error={error || undefined}>
          <textarea className="sims-input" rows={3} maxLength={DECLINE_REASON_MAX} required value={reason}
            onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <div className="sims-dialog-actions">
          <Btn type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant="danger" loading={busy}>Decline</Btn>
        </div>
      </form>
    </Modal>
  );
}

// One table for every temporary pass request list.
// tick: { verb, checked(r), enabled(r), onToggle(id) }, or null for no tick boxes. flags(r): what to show
// under the name. onDecline(r) and canDecline(r): the Decline button. status: { label, tone } in history,
// shown in a Status column in place of Photo. disabled: holds every control (while preparing).
export function PassRequestTable({ rows, nameOf, tick = null, flags = () => null, onDecline = null, canDecline = () => true,
  status = null, disabled = false, label = 'Requests' }) {
  return (
    <div className="sims-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={S.thead}>
          {tick && <th style={{ ...S.th, width: 1 }}><span className="sims-sr-only">{tick.verb}</span></th>}
          <th style={S.th}>Name</th><th style={S.th}>LRN</th><th style={S.th}>Section</th><th style={S.th}>Reason</th>
          <th style={S.th}>Requested by</th><th style={S.th}>Note</th><th style={S.th}>{status ? 'Status' : 'Photo'}</th>
          {onDecline && <th style={S.th}><span className="sims-sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{rows.map((r) => {
          const name = nameOf(r);
          const extra = flags(r);
          return (
            <tr key={r.id}>
              {tick && <td style={S.td}>
                <input type="checkbox" aria-label={`${tick.verb} ${name}`} checked={tick.checked(r)}
                  disabled={!tick.enabled(r) || disabled} onChange={() => tick.onToggle(r.id)} />
              </td>}
              <td style={S.tdStrong}>
                {name}
                {extra && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontWeight: 400 }}>{extra}</div>}
              </td>
              <td style={{ ...S.td, ...T.num }}>{r.lrn || '—'}</td>
              <td style={S.td}>{`Grade ${r.gradeLevel} - ${r.sectionName || '—'}`}</td>
              <td style={{ ...S.td, whiteSpace: 'nowrap' }}>{REASON_LABELS[r.reason] ?? '—'}</td>
              <td style={S.td}>
                {r.requestedByName || '—'}
                {r.createdAt && <div style={{ color: T.inkMuted }}>{requestDate(r.createdAt)}</div>}
              </td>
              <td style={{ ...S.td, minWidth: 180, maxWidth: 320, overflowWrap: 'break-word' }}>{r.note || '—'}</td>
              <td style={S.td}>{status ? <Badge tone={status.tone}>{status.label}</Badge> : r.hasPhoto ? 'Yes' : <Badge tone="neutral">No photo</Badge>}</td>
              {onDecline && <td style={S.tdActions}>
                {canDecline(r) && (
                  <Btn variant="ghost-danger" aria-label={`Decline the request for ${name}`} disabled={disabled}
                    onClick={() => onDecline(r)}>Decline</Btn>
                )}
              </td>}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 5: Run the new tests to verify they pass**

Run: `npx vitest run src/pages/idCards/RequestParts.test.js src/pages/idCards/PassRequestTable.test.js`
Expected: PASS (11 tests).

- [ ] **Step 6: Make `PassRequestsTab.jsx` use the moved pieces**

In `src/pages/idCards/PassRequestsTab.jsx`, replace the import block (everything above the `// Adviser requests for temporary passes` comment) with:

```jsx
import { useCallback, useMemo, useState } from 'react';
import { useDocResource } from '../../hooks/useCollection.js';
import { Badge, Btn, Card, EmptyState } from '../../components/ui.jsx';
import { TempPassSheets } from '../../components/TempPassPrintable.jsx';
import { listTempPassRequests } from '../../data/tempPasses.js';
import { canApprovePasses } from '../../../shared/tempPass.js';
import { isSelfPrint } from '../../../shared/tempPassRequests.js';
import { isAdmin } from '../../lib/access.js';
import { fullName } from '../../lib/roster.js';
import { passSectionLine, previewKey } from '../../lib/tempPass.js';
import { S, T } from '../../styles.js';
import { usePassPrinting } from './usePassPrinting.js';
import { NotPreparedList, PrintButtons, PrintMessages } from './PassPrintParts.jsx';
import RequestSwitch from './RequestSwitch.jsx';
import ApprovePasses from './ApprovePasses.jsx';
import { BLOCKER_TEXT, DeclineDialog, REASON_LABELS, requestTargets } from './PassRequestTable.jsx';
import { useRequestList } from './useRequestList.js';
```

Then, in the same file:
- delete the local `export const REASON_LABELS = …` and `const BLOCKER_TEXT = { … };` definitions;
- replace the whole `export function usePassRequestList(status, enabled = true) { … }` function (and its comment) with:

```jsx
// Waiting requests as state. IDCardsPage uses it until the tabs are reorganized (Task 9 deletes this file).
export const usePassRequestList = (status, enabled = true) => useRequestList(listTempPassRequests, status, enabled);
```

- delete the local `export function requestTargets(…) { … }` (and its comment), `const callableMessage = …`, and `function DeclineDialog(…) { … }`.

Leave everything else in the file as it is.

In `src/pages/idCards/PassRequestsTab.test.js`, change `import PassRequestsTab, { requestTargets } from './PassRequestsTab.jsx';` to `import PassRequestsTab from './PassRequestsTab.jsx';` and delete the whole `describe('requestTargets', …)` block (it now lives in `PassRequestTable.test.js`).

- [ ] **Step 7: Run every ID Cards test**

Run: `npx vitest run src/pages/idCards src/lib`
Expected: PASS. In particular `PassRequestsTab.test.js` and `TempPassesTab.test.js` still pass unchanged apart from the moved block.

- [ ] **Step 8: Commit**

```bash
git add src/pages/idCards/useRequestList.js src/pages/idCards/RequestParts.jsx src/pages/idCards/RequestParts.test.js src/pages/idCards/PassRequestTable.jsx src/pages/idCards/PassRequestTable.test.js src/pages/idCards/PassRequestsTab.jsx src/pages/idCards/PassRequestsTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "refactor(sims): share the request table, list hook and list states

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: To approve

**Files:**
- Create: `src/pages/idCards/PassApproveTab.jsx`
- Test: `src/pages/idCards/PassApproveTab.test.js`
- Modify: `src/pages/idCards/ApprovePasses.jsx`, `src/pages/idCards/ApprovePasses.test.js`, `src/pages/idCards/PassPrintParts.jsx`

**Interfaces:**
- Consumes: `splitWaiting` (Task 1); `PassRequestTable`, `DeclineDialog`, `blockerText` (Task 2); `RequestListState`, `TruncatedNote` (Task 2); `ApprovePasses` (`selected`, `total`, `allSelected`, `disabled`, `canApprove`, `nameOf`, `onToggleAll`, `onDone`).
- Produces:
  - `<PassApproveTab me students pending onRequestsChanged />`, where `pending` is the shared waiting list `{ requests, truncated, loading, error, reload }`.
  - `<PrincipalMissing admin />` exported from `PassPrintParts.jsx`.

- [ ] **Step 1: Write the failing tests**

In `src/pages/idCards/ApprovePasses.test.js`, replace the test `offers Select all only when something can be approved` with:

```js
  it('offers Select all only when something can be approved', () => {
    expect(render()).toContain('>Select all<');
    expect(render({ allSelected: true })).toContain('>Clear selection<');
    expect(render({ total: 0 })).toMatch(/disabled=""[^>]*>Select all</);
    expect(render()).not.toContain('Passes advisers will print');
  });
```

Create `src/pages/idCards/PassApproveTab.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ settings: null }));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn() }));
vi.mock('../../hooks/useCollection.js', () => ({ useDocResource: () => ({ data: fixture.settings, loading: false, error: null }) }));

import PassApproveTab from './PassApproveTab.jsx';

const h = React.createElement;
const learner = (id, lastName) => ({ id, lrn: `1000000000${id.slice(1)}`, firstName: 'Ana', lastName });
const students = [learner('s1', 'Abad'), learner('s2', 'Bautista'), learner('s3', 'Cruz')];
const request = (id, studentId, over = {}) => ({ id, studentId, displayName: 'x', lrn: '', sectionId: 'g8', sectionName: 'Rizal', gradeLevel: 8, reason: 'new', note: '',
  requestedByName: 'Ava Adviser', createdAt: Date.UTC(2026, 11, 4, 4), status: 'pending', hasPhoto: true, method: 'self', blocker: null, prepared: false, ...over });
const rows = [request('r1', 's1'), request('r2', 's2', { method: 'office' }), request('r3', 's3', { blocker: 'official-printed', reason: 'lost' })];
const pendingOf = (requests, over = {}) => ({ requests, truncated: false, loading: false, error: null, reload() {}, ...over });
const render = (me, pending = pendingOf(rows)) => renderToStaticMarkup(h(PassApproveTab, { me, students, pending }));
const row = (html, name) => html.match(new RegExp(`<tr>(?:(?!</tr>)[\\s\\S])*${name}(?:(?!</tr>)[\\s\\S])*</tr>`))?.[0] ?? '';

beforeEach(() => { fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' }; });

describe('To approve', () => {
  it.each([[{ role: 'admin' }], [{ role: 'glc', gradeLevel: 8 }]])('lists only the passes advisers print, for %o to approve', (me) => {
    const html = render(me);
    expect(html).toContain('Advisers print these passes themselves after you approve them.');
    expect(html).toContain('ABAD, ANA');
    expect(html).not.toContain('BAUTISTA, ANA');
    expect(row(html, 'ABAD, ANA')).toContain('aria-label="Approve ABAD, ANA"');
    expect(html).not.toContain('aria-label="Select ');
    expect(html).toContain('>Select all<');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Approve \(0\)<\/button>/);
    expect(html).toContain('Dec 4, 2026');
  });
  it('suggests declining a request that can no longer be met, and keeps it from being ticked', () => {
    const cruz = row(render({ role: 'admin' }), 'CRUZ, ANA');
    expect(cruz).toContain('>Decline suggested<');
    expect(cruz).toContain('Official ID already issued');
    expect(cruz).toMatch(/<input[^>]*aria-label="Approve CRUZ, ANA"[^>]*disabled=""/);
    expect(cruz).toContain('>Decline<');
  });
  it('offers Decline on every row', () => {
    expect(row(render({ role: 'admin' }), 'ABAD, ANA')).toContain('>Decline<');
  });
  it('asks for the principal before approving', () => {
    fixture.settings = { principalName: '', principalTitle: '' };
    expect(render({ role: 'admin' })).toContain('Add the principal&#x27;s name and title in Settings before printing.');
    expect(render({ role: 'glc', gradeLevel: 8 })).toContain('Ask an administrator to add the principal&#x27;s name and title in Settings before printing.');
  });
  it('says when nothing waits for approval', () => {
    const html = render({ role: 'admin' }, pendingOf([rows[1]]));
    expect(html).toContain('No passes waiting for approval');
    expect(html).toContain('Requests from advisers who print their own passes appear here.');
    expect(html).toMatch(/disabled=""[^>]*>Select all</);
  });
  it('says when only the first 200 requests are shown', () => {
    expect(render({ role: 'admin' }, pendingOf(rows, { truncated: true }))).toContain('Only the first 200 requests are shown.');
  });
  it('keeps every control out of the printed page', () => {
    expect(render({ role: 'admin' })).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pages/idCards/ApprovePasses.test.js src/pages/idCards/PassApproveTab.test.js`
Expected: FAIL. `ApprovePasses` still says "Select all to approve", and `PassApproveTab.jsx` does not exist.

- [ ] **Step 3: Share the principal message**

In `src/pages/idCards/PassPrintParts.jsx`, add above `PrintMessages`:

```jsx
// The principal's name and title print on every pass, so nothing is prepared or approved without them.
export function PrincipalMissing({ admin }) {
  return (
    <p role="alert" className="sims-feedback">
      {admin ? "Add the principal's name and title in Settings before printing."
        : "Ask an administrator to add the principal's name and title in Settings before printing."}
    </p>
  );
}
```

and in `PrintMessages`, replace the `{principalMissing && ( <p role="alert" …>…</p> )}` block with:

```jsx
      {principalMissing && <PrincipalMissing admin={admin} />}
```

- [ ] **Step 4: Turn `ApprovePasses` into the To approve header**

In `src/pages/idCards/ApprovePasses.jsx`, replace the comment above `export default function ApprovePasses` with:

```jsx
// The To approve controls (spec 2026-12-10, tabs 2026-12-12): Select all and Approve for requests that
// advisers print themselves. Office printing lives in To print, so one click never does both.
```

and replace the first `<div>` of its returned markup (the one with `marginTop: 12` and the "Passes advisers will print:" label) so the return reads:

```jsx
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Btn variant="ghost" disabled={disabled || busy || total === 0} onClick={onToggleAll}>{allSelected ? 'Clear selection' : 'Select all'}</Btn>
        <Btn loading={busy} disabled={disabled || !canApprove || selected.length === 0} onClick={() => (lost ? setConfirming(true) : run())}>{`Approve (${selected.length})`}</Btn>
      </div>
      {error && <p role="alert" className="sims-feedback">{error}</p>}
      {result?.message && <p role="status" style={{ margin: '8px 0 0', fontSize: 13 }}>{result.message}</p>}
      {result?.notApproved.length > 0 && (
        <ul role="alert" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, fontSize: 13 }}>
          {result.notApproved.map(({ id, text }) => <li key={id} style={{ padding: '2px 0' }}>{text}</li>)}
        </ul>
      )}
      {confirming && (
        <Confirm title="Approve lost passes?" label="Approve" danger={false}
          message={`${lost === 1 ? 'One selected pass was' : `${lost} selected passes were`} reported lost. The old QR stops working as soon as you approve.`}
          onYes={() => { setConfirming(false); run(); }} onNo={() => setConfirming(false)} />
      )}
    </div>
  );
```

(`PassRequestsTab.jsx` still renders `ApprovePasses` until Task 9; it keeps working with the new labels.)

- [ ] **Step 5: Write the tab**

Create `src/pages/idCards/PassApproveTab.jsx`:

```jsx
import { useMemo, useState } from 'react';
import { useDocResource } from '../../hooks/useCollection.js';
import { Badge, Card } from '../../components/ui.jsx';
import { isAdmin } from '../../lib/access.js';
import { splitWaiting } from '../../lib/idCardTabs.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';
import ApprovePasses from './ApprovePasses.jsx';
import { PrincipalMissing } from './PassPrintParts.jsx';
import { DeclineDialog, PassRequestTable, blockerText } from './PassRequestTable.jsx';
import { RequestListState, TruncatedNote } from './RequestParts.jsx';

// To approve (spec 2026-12-12): waiting requests that advisers print themselves, for administrators and
// grade level coordinators (own grade; the server lists only those). pending: the waiting list IDCardsPage
// shares with the tab counts; onRequestsChanged reloads it.
export default function PassApproveTab({ me, students, pending, onRequestsChanged }) {
  const admin = isAdmin(me);
  const settings = useDocResource('settings/app');
  const principalMissing = !settings.loading
    && (!String(settings.data?.principalName ?? '').trim() || !String(settings.data?.principalTitle ?? '').trim());
  const canApprove = !settings.loading && !principalMissing;

  const requests = useMemo(() => splitWaiting(pending?.requests ?? []).toApprove, [pending]);
  const approvable = useMemo(() => requests.filter((r) => !r.blocker), [requests]);
  const [picked, setPicked] = useState(() => new Set());
  // Derived from the live list, so a request approved or declined elsewhere drops out of the selection.
  const selected = useMemo(() => approvable.filter((r) => picked.has(r.id)), [approvable, picked]);
  const allSelected = approvable.length > 0 && selected.length === approvable.length;
  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const nameOf = (r) => { const student = studentsById.get(r.studentId); return student ? fullName(student) : r.displayName || 'A learner'; };
  const [declining, setDeclining] = useState(null);
  const [declined, setDeclined] = useState('');

  return (
    <>
      <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
        <Card style={{ padding: 20, marginBottom: 16 }}>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>Advisers print these passes themselves after you approve them.</p>
          {principalMissing && <PrincipalMissing admin={admin} />}
          {declined && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{declined}</p>}
          <ApprovePasses selected={selected} total={approvable.length} allSelected={allSelected} disabled={false} canApprove={canApprove}
            nameOf={nameOf} onToggleAll={() => setPicked(allSelected ? new Set() : new Set(approvable.map((r) => r.id)))}
            onDone={() => onRequestsChanged?.()} />
          <TruncatedNote list={pending} />
        </Card>

        <RequestListState list={{ ...pending, requests }}
          empty={['No passes waiting for approval', 'Requests from advisers who print their own passes appear here.']}>
          <PassRequestTable rows={requests} nameOf={nameOf} label="Passes to approve"
            tick={{ verb: 'Approve', checked: (r) => selected.includes(r), enabled: (r) => !r.blocker, onToggle: toggle }}
            flags={(r) => (r.blocker ? (
              <><Badge tone="warning">Decline suggested</Badge><span style={{ color: T.inkMuted }}>{blockerText(r)}</span></>
            ) : null)}
            onDecline={(r) => { setDeclined(''); setDeclining(r); }} />
        </RequestListState>
      </div>

      {declining && (
        <DeclineDialog request={declining} name={nameOf(declining)} onClose={() => setDeclining(null)}
          onDeclined={() => { setDeclining(null); setDeclined('Request declined. The adviser was notified.'); onRequestsChanged?.(); }}
          onRefused={() => onRequestsChanged?.()} />
      )}
    </>
  );
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run src/pages/idCards`
Expected: PASS, including `PassRequestsTab.test.js` (its assertions do not depend on the approve labels) and the new `PassApproveTab.test.js` (8 tests).

- [ ] **Step 7: Commit**

```bash
git add src/pages/idCards/PassApproveTab.jsx src/pages/idCards/PassApproveTab.test.js src/pages/idCards/ApprovePasses.jsx src/pages/idCards/ApprovePasses.test.js src/pages/idCards/PassPrintParts.jsx
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): To approve tab for passes advisers print

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: To print

**Files:**
- Create: `src/pages/idCards/PassPrintTab.jsx`
- Test: `src/pages/idCards/PassPrintTab.test.js`

**Interfaces:**
- Consumes: `splitWaiting` (Task 1); `PassRequestTable`, `DeclineDialog`, `blockerText`, `requestTargets`, `RequestListState`, `TruncatedNote` (Task 2); `usePassPrinting`, `PrintMessages`, `PrintButtons`, `NotPreparedList` (unchanged).
- Produces: `<PassPrintTab me schoolYear sections enrollments students passes pending onRequestsChanged />`.

- [ ] **Step 1: Write the failing test**

Create `src/pages/idCards/PassPrintTab.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ settings: null }));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({
  issueTempPasses: vi.fn(), listTempPassRequests: vi.fn(() => new Promise(() => {})),
  fulfilTempPassRequests: vi.fn(), markTempPassRequestsPrinted: vi.fn(), declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn(),
}));
vi.mock('../../data/photos.js', () => ({ getStudentPhoto: vi.fn(), photoDataUrl: vi.fn() }));
vi.mock('../../hooks/useCollection.js', () => ({
  useDocResource: () => ({ data: fixture.settings, loading: false, error: null }),
}));

import PassPrintTab from './PassPrintTab.jsx';

const h = React.createElement;
const schoolYear = '2026-2027';
const sections = [{ id: 'g8', gradeLevel: 8, name: 'Rizal', schoolYear }, { id: 'g11', gradeLevel: 11, name: 'Luna', strand: 'STEM', schoolYear }];
const learner = (id, lastName, over = {}) => ({ id, lrn: `1000000000${id.slice(1)}`, firstName: 'Ana', lastName, sex: 'F', status: 'active', photo: { path: `student_photos/${id}.jpg` }, ...over });
const students = [learner('s1', 'Abad'), learner('s2', 'Bautista', { photo: null }), learner('s3', 'Cruz'), learner('s4', 'Diaz')];
const enrollments = students.map((s) => ({ studentId: s.id, sectionId: s.id === 's4' ? 'g11' : 'g8', gradeLevel: s.id === 's4' ? 11 : 8, schoolYear, status: 'enrolled' }));
const request = (id, studentId, over = {}) => {
  const s = students.find((x) => x.id === studentId);
  return { id, studentId, displayName: `${s.firstName} ${s.lastName}`, lrn: s.lrn, sectionId: 'g8', sectionName: 'Rizal', gradeLevel: 8, reason: 'new', note: '',
    requestedByName: 'Ava Adviser', createdAt: 1, status: 'pending', hasPhoto: !!s.photo, blocker: null, prepared: false, ...over };
};
const requests = [
  request('r1', 's1', { note: 'Lost on the bus' }),
  request('r2', 's2', { reason: 'lost' }),
  request('r3', 's3', { reason: 'damaged', blocker: 'official-printed' }),
  request('r4', 's4', { reason: 'damaged', sectionId: 'g11', sectionName: 'Luna', gradeLevel: 11, prepared: true }),
];
const pendingOf = (rows, over = {}) => ({ requests: rows, truncated: false, loading: false, error: null, reload: () => {}, ...over });
const render = (me, pending = pendingOf(requests)) => renderToStaticMarkup(h(PassPrintTab, {
  me, schoolYear, sections, enrollments, students, passes: [], pending,
}));
const row = (html, name) => html.match(new RegExp(`<tr>(?:(?!</tr>)[\\s\\S])*${name}(?:(?!</tr>)[\\s\\S])*</tr>`))?.[0] ?? '';

beforeEach(() => { fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' }; });

describe('To print', () => {
  it.each([[{ role: 'logistic' }], [{ role: 'glc', gradeLevel: 8 }], [{ role: 'admin' }]])('lists the passes the office prints for %o, with reason, adviser, note and photo', (me) => {
    const html = render(me);
    expect(html).toContain('The office prints these. Mark them as printed once the passes are out.');
    for (const header of ['Name', 'LRN', 'Section', 'Reason', 'Requested by', 'Note', 'Photo']) expect(html).toContain(`>${header}</th>`);
    expect(row(html, 'ABAD, ANA')).toContain('>New pass<');
    expect(row(html, 'BAUTISTA, ANA')).toContain('>Lost<');
    expect(row(html, 'CRUZ, ANA')).toContain('>Damaged<');
    expect(row(html, 'ABAD, ANA')).toContain('Ava Adviser');
    expect(row(html, 'ABAD, ANA')).toContain('Lost on the bus');
    expect(row(html, 'ABAD, ANA')).toContain('>Yes<');
    expect(row(html, 'BAUTISTA, ANA')).toContain('>No photo<');
    expect(row(html, 'ABAD, ANA')).toContain('Grade 8 - Rizal');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Prepare passes \(0\)<\/button>/);
    expect(html).not.toContain('Mark as printed');
    expect(html).not.toContain('aria-label="Show requests"');
    expect(html).not.toContain('Adviser requests:');
  });
  it('leaves out the passes advisers print', () => {
    const html = render({ role: 'admin' }, pendingOf([request('r1', 's1', { method: 'self' }), request('r2', 's2', { method: 'office' })]));
    expect(html).not.toContain('ABAD, ANA');
    expect(row(html, 'BAUTISTA, ANA')).toContain('aria-label="Select BAUTISTA, ANA"');
    expect(html).not.toContain('Adviser will print');
    expect(html).not.toContain('>Approve (');
  });
  it('suggests declining a request that can no longer be met, and keeps it from being ticked', () => {
    const html = render({ role: 'logistic' });
    const cruz = row(html, 'CRUZ, ANA');
    expect(cruz).toContain('>Decline suggested<');
    expect(cruz).toContain('Official ID already issued');
    expect(cruz).toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
    expect(cruz).toContain('>Decline<');
    expect(row(html, 'ABAD, ANA')).not.toMatch(/<input[^>]*disabled=""/);
    expect(row(html, 'ABAD, ANA')).toContain('>Decline<');
  });
  it('shows a prepared request as prepared, without Decline, and keeps it printable', () => {
    const diaz = row(render({ role: 'logistic' }), 'DIAZ, ANA');
    expect(diaz).toContain('>Prepared<');
    expect(diaz).not.toContain('>Decline<');
    expect(diaz).not.toContain('Decline suggested');
    expect(diaz).not.toMatch(/<input[^>]*disabled=""/);
  });
  it('suggests declining a prepared request that can no longer be met, and keeps it from being ticked', () => {
    const html = render({ role: 'logistic' }, pendingOf([request('r3', 's3', { blocker: 'not-in-class', prepared: true })]));
    expect(html).toContain('>Decline suggested<');
    expect(html).toContain('>Decline<');
    expect(html).toContain('>Prepared<');
    expect(html).toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
  });
  it('says when only the first 200 requests are shown', () => {
    expect(render({ role: 'logistic' })).not.toContain('first 200');
    expect(render({ role: 'logistic' }, pendingOf(requests, { truncated: true }))).toContain('Only the first 200 requests are shown.');
  });
  it('says when nothing is waiting to print', () => {
    const html = render({ role: 'logistic' }, pendingOf([]));
    expect(html).toContain('No passes to print');
    expect(html).toContain('Requests the office prints appear here.');
  });
  it('asks for the principal before preparing', () => {
    fixture.settings = { principalName: '', principalTitle: '' };
    expect(render({ role: 'logistic' })).toContain('Ask an administrator to add the principal&#x27;s name and title in Settings before printing.');
    expect(render({ role: 'admin' })).toContain('Add the principal&#x27;s name and title in Settings before printing.');
  });
  it('keeps every control out of the printed page', () => {
    expect(render({ role: 'logistic' })).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pages/idCards/PassPrintTab.test.js`
Expected: FAIL, because `./PassPrintTab.jsx` does not exist.

- [ ] **Step 3: Write the tab**

Create `src/pages/idCards/PassPrintTab.jsx`:

```jsx
import { useCallback, useMemo, useState } from 'react';
import { useDocResource } from '../../hooks/useCollection.js';
import { Badge, Btn, Card } from '../../components/ui.jsx';
import { TempPassSheets } from '../../components/TempPassPrintable.jsx';
import { isAdmin } from '../../lib/access.js';
import { splitWaiting } from '../../lib/idCardTabs.js';
import { fullName } from '../../lib/roster.js';
import { passSectionLine, previewKey } from '../../lib/tempPass.js';
import { T } from '../../styles.js';
import { usePassPrinting } from './usePassPrinting.js';
import { NotPreparedList, PrintButtons, PrintMessages } from './PassPrintParts.jsx';
import { DeclineDialog, PassRequestTable, blockerText, requestTargets } from './PassRequestTable.jsx';
import { RequestListState, TruncatedNote } from './RequestParts.jsx';

// To print (spec 2026-12-12): waiting requests the office prints. Administrators, grade level coordinators
// (own grade) and logistic operators prepare, print and mark them, or decline them.
// pending: the waiting list IDCardsPage shares with the tab counts; onRequestsChanged reloads it.
export default function PassPrintTab({ me, schoolYear, sections, enrollments, students, passes, pending, onRequestsChanged }) {
  const admin = isAdmin(me);
  const settingsResource = useDocResource('settings/app');
  const principalName = String(settingsResource.data?.principalName ?? '').trim();
  const principalTitle = String(settingsResource.data?.principalTitle ?? '').trim();
  const principalMissing = !settingsResource.loading && (!principalName || !principalTitle);
  const canPrepare = !settingsResource.loading && !principalMissing;

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const enrolled = useMemo(() => new Map(enrollments
    .filter((e) => e.status === 'enrolled' && e.schoolYear === schoolYear).map((e) => [e.studentId, e])), [enrollments, schoolYear]);
  const sectionsById = useMemo(() => new Map(sections.filter((s) => s.schoolYear === schoolYear).map((s) => [s.id, s])), [sections, schoolYear]);
  const waiting = useMemo(() => splitWaiting(pending?.requests ?? []).toPrint, [pending]);
  const targetOf = useMemo(() => new Map(requestTargets(waiting, { studentsById, enrolled, sectionsById }).map((t) => [t.requestId, t])),
    [waiting, studentsById, enrolled, sectionsById]);
  // A request that can no longer be met is declined, even when prepared (the server allows that), never printed.
  const tickable = useCallback((r) => !r.blocker && targetOf.has(r.id), [targetOf]);
  const printableIds = useMemo(() => waiting.filter(tickable).map((r) => r.id), [waiting, tickable]);

  const [picked, setPicked] = useState(() => new Set());
  const selected = useMemo(() => printableIds.filter((id) => picked.has(id)), [printableIds, picked]);
  const allSelected = printableIds.length > 0 && selected.length === printableIds.length;
  const selectionKey = previewKey({ sectionId: 'requests', principalName, principalTitle,
    learners: selected.map((requestId) => {
      const { studentId, student, section } = targetOf.get(requestId);
      return { id: studentId, name: fullName(student), lrn: student.lrn, requestId, photo: student.photo?.path, sectionLine: passSectionLine(section) };
    }) });

  const passesById = useMemo(() => new Map(passes.map((p) => [p.id, p])), [passes]);
  const printing = usePassPrinting({ principalName, principalTitle, passesById, selectionKey,
    onPrepared: onRequestsChanged, onMarked: onRequestsChanged });
  const { preview, preparing } = printing;
  const [declining, setDeclining] = useState(null);
  const [declined, setDeclined] = useState('');

  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setPicked(allSelected ? new Set() : new Set(printableIds));
  const prepare = () => { setDeclined(''); printing.prepare(selected.map((id) => targetOf.get(id))); };
  const nameOfRequest = (r) => { const student = studentsById.get(r.studentId); return student ? fullName(student) : r.displayName || 'A learner'; };
  const nameOf = ({ studentId, requestId }) => nameOfRequest(waiting.find((x) => x.id === requestId) ?? { studentId });
  const flags = (r) => {
    const missing = !r.blocker && !targetOf.has(r.id);
    if (!r.prepared && !r.blocker && !missing) return null;
    return (
      <>
        {r.prepared && <Badge tone="info">Prepared</Badge>}
        {r.blocker && <Badge tone="warning">Decline suggested</Badge>}
        {r.blocker && <span style={{ color: T.inkMuted }}>{blockerText(r)}</span>}
        {missing && <span style={{ color: T.inkMuted }}>Learner record not available here</span>}
      </>
    );
  };

  return (
    <>
      <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
        <Card style={{ padding: 20, marginBottom: 16 }}>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>The office prints these. Mark them as printed once the passes are out.</p>
          <PrintMessages printing={printing} admin={admin} principalMissing={principalMissing} />
          {declined && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{declined}</p>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn variant="ghost" disabled={printableIds.length === 0 || preparing} onClick={toggleAll}>
              {allSelected ? 'Clear selection' : 'Select all printable'}
            </Btn>
            <PrintButtons printing={printing} count={selected.length} canPrepare={canPrepare} onPrepare={prepare} />
          </div>
          <TruncatedNote list={pending} />
        </Card>

        <NotPreparedList preview={preview} nameOf={nameOf} />

        <RequestListState list={{ ...pending, requests: waiting }} empty={['No passes to print', 'Requests the office prints appear here.']}>
          <PassRequestTable rows={waiting} nameOf={nameOfRequest} label="Passes to print" disabled={preparing}
            tick={{ verb: 'Select', checked: (r) => selected.includes(r.id), enabled: tickable, onToggle: toggle }}
            flags={flags} onDecline={(r) => { setDeclined(''); setDeclining(r); }} canDecline={(r) => !r.prepared || !!r.blocker} />
        </RequestListState>
      </div>

      {preview && preview.items.length > 0 && <TempPassSheets passes={preview.items} />}
      {declining && (
        <DeclineDialog request={declining} name={nameOfRequest(declining)} onClose={() => setDeclining(null)}
          onDeclined={() => { setDeclining(null); setDeclined('Request declined. The adviser was notified.'); onRequestsChanged?.(); }}
          onRefused={() => onRequestsChanged?.()} />
      )}
    </>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/pages/idCards/PassPrintTab.test.js`
Expected: PASS (11 tests).

- [ ] **Step 5: Commit**

```bash
git add src/pages/idCards/PassPrintTab.jsx src/pages/idCards/PassPrintTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): To print tab for passes the office prints

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Temporary pass request history

**Files:**
- Create: `src/pages/idCards/PassHistoryTab.jsx`
- Test: `src/pages/idCards/PassHistoryTab.test.js`

**Interfaces:**
- Consumes: `useRequestList`, `RequestListState`, `StatusFilter`, `TruncatedNote`, `PassRequestTable` (Task 2); `listTempPassRequests(status)`; `canApprovePasses`; `isSelfPrint`.
- Produces: `<PassHistoryTab me students />`; `historyFilters(me)` → `[[key, label]]`; `historyRows(rows, me)` → rows.

- [ ] **Step 1: Write the failing test**

Create `src/pages/idCards/PassHistoryTab.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ listTempPassRequests: vi.fn(() => new Promise(() => {})), declineTempPassRequest: vi.fn() }));

import PassHistoryTab, { historyRows } from './PassHistoryTab.jsx';

const h = React.createElement;
const render = (me) => renderToStaticMarkup(h(PassHistoryTab, { me, students: [] }));
const labels = (html) => [...html.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g)].map((m) => m[1]);

describe('Temporary pass request history', () => {
  it.each([[{ role: 'admin' }], [{ role: 'glc', gradeLevel: 8 }]])('gives %o Approved, Printed and Declined, starting with Approved', (me) => {
    const html = render(me);
    expect(labels(html)).toEqual(['Approved: adviser can print', 'Printed', 'Declined']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Approved: adviser can print</);
  });
  it('gives a logistic operator Printed and Declined, starting with Printed', () => {
    const html = render({ role: 'logistic' });
    expect(labels(html)).toEqual(['Printed', 'Declined']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Printed</);
  });
  it('leaves out requests advisers print for a logistic operator', () => {
    const rows = [{ id: '1', method: 'self' }, { id: '2', method: 'office' }, { id: '3' }];
    expect(historyRows(rows, { role: 'logistic' }).map((r) => r.id)).toEqual(['2', '3']);
    expect(historyRows(rows, { role: 'admin' })).toBe(rows);
  });
  it('shows loading while the list arrives, and has no actions', () => {
    const html = render({ role: 'admin' });
    expect(html).toContain('Loading requests…');
    expect(html).not.toContain('Decline');
    expect(html).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pages/idCards/PassHistoryTab.test.js`
Expected: FAIL, because `./PassHistoryTab.jsx` does not exist.

- [ ] **Step 3: Write the tab**

Create `src/pages/idCards/PassHistoryTab.jsx`:

```jsx
import { useMemo, useState } from 'react';
import { Card } from '../../components/ui.jsx';
import { listTempPassRequests } from '../../data/tempPasses.js';
import { canApprovePasses } from '../../../shared/tempPass.js';
import { isSelfPrint } from '../../../shared/tempPassRequests.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';
import { PassRequestTable } from './PassRequestTable.jsx';
import { RequestListState, StatusFilter, TruncatedNote } from './RequestParts.jsx';
import { useRequestList } from './useRequestList.js';

const FILTERS = [['approved', 'Approved: adviser can print'], ['printed', 'Printed'], ['declined', 'Declined']];
const STATUS = {
  approved: { label: 'Approved: adviser can print', tone: 'info' },
  printed: { label: 'Printed', tone: 'success' },
  declined: { label: 'Declined', tone: 'warning' },
};
const EMPTY = {
  approved: ['No approved requests', 'Passes approved for advisers to print this school year appear here.'],
  printed: ['No printed requests yet', 'Requests marked as printed this school year appear here.'],
  declined: ['No declined requests', 'Requests declined this school year appear here.'],
};

// Logistic operators never see requests advisers print (spec 2026-12-12), and only those are approved.
export const historyFilters = (me) => (canApprovePasses(me) ? FILTERS : FILTERS.filter(([key]) => key !== 'approved'));
export const historyRows = (rows, me) => (canApprovePasses(me) ? rows : rows.filter((r) => !isSelfPrint(r)));

// Temporary pass › Request history: finished requests this school year, read-only.
export default function PassHistoryTab({ me, students }) {
  const filters = historyFilters(me);
  const [filter, setFilter] = useState(filters[0][0]);
  const list = useRequestList(listTempPassRequests, filter);
  const rows = useMemo(() => historyRows(list.requests, me), [list.requests, me]);
  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const nameOf = (r) => { const student = studentsById.get(r.studentId); return student ? fullName(student) : r.displayName || 'A learner'; };
  return (
    <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <StatusFilter filters={filters} value={filter} onChange={setFilter} />
        <TruncatedNote list={list} />
      </Card>
      <RequestListState list={{ ...list, requests: rows }} empty={EMPTY[filter]}>
        <PassRequestTable rows={rows} nameOf={nameOf} status={STATUS[filter]} label="Request history" />
      </RequestListState>
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/pages/idCards/PassHistoryTab.test.js`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/pages/idCards/PassHistoryTab.jsx src/pages/idCards/PassHistoryTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): request history for temporary passes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Reprint requests

**Files:**
- Modify: `src/pages/idCards/QrRequestsTab.jsx`
- Test: `src/pages/idCards/QrRequestsTab.test.js`

**Interfaces:**
- Consumes: `approveQrReprint(id)`, `declineQrReprint(id, reason)`, `listQrReprintRequests(status)` from `src/data/qrReprints.js`; `useRequestList`, `RequestListState`, `TruncatedNote`, `requestDate` (Task 2).
- Produces:
  - `<QrRequestsTab pending onChanged />`, where `pending` is IDCardsPage's waiting QR list and `onChanged` reloads it.
  - `<QrRequestTable rows filter busy readOnly? tick? onApprove? onDecline? label? />`, with `tick: { checked(r), onToggle(id) }`.
  - `needsAction(rows)` → approved rows not in the batch or with a blocker.
  - `addSelectedToBatch(selected, nameOf, approve = approveQrReprint)` → `{ message, notAdded: [{ id, text }] }`.
  - `qrMessage(error, fallback)` → string.

- [ ] **Step 1: Write the failing tests**

Replace the whole of `src/pages/idCards/QrRequestsTab.test.js` with:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));

import QrRequestsTab, { QrRequestTable, addSelectedToBatch, needsAction } from './QrRequestsTab.jsx';

const h = React.createElement;
const row = (id, over = {}) => ({ id, studentId: `s${id}`, displayName: `Learner ${id}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: '', requestedByName: 'Ava Adviser', status: 'pending', createdAt: Date.UTC(2026, 11, 4, 4), declineReason: '', blocker: null, inBatch: false, ...over });
const tick = { checked: () => false, onToggle() {} };
const table = (props) => renderToStaticMarkup(h(QrRequestTable, { rows: [], filter: 'pending', busy: false, onApprove() {}, onDecline() {}, ...props }));

describe('QrRequestTable', () => {
  it('offers a tick box and Decline on a waiting request, with no Approve button', () => {
    const html = table({ rows: [row('1', { note: 'Fell in the river' })], tick });
    expect(html).toContain('Learner 1');
    expect(html).toContain('Lost');
    expect(html).toContain('Fell in the river');
    expect(html).toContain('Ava Adviser');
    expect(html).toContain('Dec 4, 2026');
    expect(html).toContain('aria-label="Select Learner 1"');
    expect(html).toContain('>Decline<');
    expect(html).not.toContain('>Approve<');
  });
  it('suggests declining a request that can no longer be met, and keeps it from being ticked', () => {
    const html = table({ rows: [row('2', { blocker: 'not-in-class' })], tick });
    expect(html).toContain('Decline suggested');
    expect(html).toMatch(/<input[^>]*aria-label="Select Learner 2"[^>]*disabled=""/);
  });
  it('shows approved requests in the batch, and offers Add to batch again when one left it', () => {
    expect(table({ filter: 'approved', rows: [row('3', { status: 'approved', inBatch: true })] })).toContain('In saved batch');
    const html = table({ filter: 'approved', rows: [row('4', { status: 'approved', inBatch: false })] });
    expect(html).toContain('Not in batch');
    expect(html).toContain('Add to batch again');
    expect(html).not.toContain('<input');
  });
  it('shows the decline reason in history and no actions', () => {
    const html = table({ filter: 'declined', readOnly: true, rows: [row('5', { status: 'declined', declineReason: 'Card found' })] });
    expect(html).toContain('Card found');
    expect(html).not.toContain('<button');
  });
  it('shows approved history read-only, with the batch label and without Decline suggested', () => {
    const html = table({ filter: 'approved', readOnly: true, rows: [row('6', { status: 'approved', inBatch: false, blocker: 'inactive' })] });
    expect(html).toContain('Not in batch');
    expect(html).not.toContain('Decline suggested');
    expect(html).not.toContain('<button');
  });
});

describe('needsAction', () => {
  it('keeps approved requests that left the batch or can no longer be met', () => {
    const rows = [row('1', { inBatch: true }), row('2', { inBatch: false }), row('3', { inBatch: true, blocker: 'inactive' })];
    expect(needsAction(rows).map((r) => r.id)).toEqual(['2', '3']);
  });
});

describe('addSelectedToBatch', () => {
  const nameOf = (r) => r.displayName;
  it('adds every selected request and says how many', async () => {
    const approve = vi.fn(async () => ({ ok: true }));
    expect(await addSelectedToBatch([row('1'), row('2')], nameOf, approve)).toEqual({ message: '2 added to the Saved batch.', notAdded: [] });
    expect(approve.mock.calls).toEqual([['1'], ['2']]);
  });
  it('keeps going when one fails, and names it with the reason', async () => {
    const approve = async (id) => {
      if (id === '1') throw Object.assign(new Error('No LRN on record.'), { code: 'functions/failed-precondition' });
      return { ok: true };
    };
    expect(await addSelectedToBatch([row('1'), row('2')], nameOf, approve)).toEqual({ message: '1 added to the Saved batch.',
      notAdded: [{ id: '1', text: 'Not added: Learner 1 — No LRN on record.' }] });
  });
  it('gives no success message when nothing was added, and a plain reason for an unknown failure', async () => {
    const approve = async () => { throw new Error('network'); };
    expect(await addSelectedToBatch([row('1')], nameOf, approve)).toEqual({ message: '', notAdded: [{ id: '1', text: 'Not added: Learner 1 — please try again' }] });
  });
});

describe('Reprint requests tab', () => {
  const pendingOf = (requests, over = {}) => ({ requests, truncated: false, loading: false, error: null, reload() {}, ...over });
  const render = (pending) => renderToStaticMarkup(h(QrRequestsTab, { pending, onChanged() {} }));
  it('lists waiting requests with Select all and Add to Saved batch', () => {
    const html = render(pendingOf([row('1'), row('2', { blocker: 'no-lrn' })]));
    expect(html).toContain('Adding a learner to the Saved batch approves the request. Printing the batch closes it and tells the adviser.');
    expect(html).toContain('>Select all<');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Add to Saved batch \(0\)<\/button>/);
    expect(html).toContain('aria-label="Select Learner 1"');
    expect(html).toMatch(/<input[^>]*aria-label="Select Learner 2"[^>]*disabled=""/);
  });
  it('says when nothing is waiting', () => {
    const html = render(pendingOf([]));
    expect(html).toContain('No reprint requests waiting');
    expect(html).toContain('QR reprint requests from class advisers appear here.');
    expect(html).toMatch(/disabled=""[^>]*>Select all</);
  });
  it('says when only the first 200 requests are shown', () => {
    expect(render(pendingOf([row('1')], { truncated: true }))).toContain('Only the first 200 requests are shown.');
  });
  it('offers Try again when the list failed', () => {
    expect(render(pendingOf([], { error: new Error('x') }))).toContain('Could not load the requests. Please try again.');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pages/idCards/QrRequestsTab.test.js`
Expected: FAIL. `addSelectedToBatch` and `needsAction` are not exported, and the waiting row still shows Approve.

- [ ] **Step 3: Rewrite the tab**

Replace the whole of `src/pages/idCards/QrRequestsTab.jsx` with:

```jsx
import { useMemo, useState } from 'react';
import { Badge, Btn, Card, Field, Modal } from '../../components/ui.jsx';
import { approveQrReprint, declineQrReprint, listQrReprintRequests } from '../../data/qrReprints.js';
import { QR_DECLINE_MAX } from '../../../shared/qrReprints.js';
import { S, T } from '../../styles.js';
import { RequestListState, TruncatedNote, requestDate } from './RequestParts.jsx';
import { useRequestList } from './useRequestList.js';

// Official QR ID › Reprint requests (spec 2026-12-04 Part 1; tabs 2026-12-12). Adding a request to the
// Saved batch approves it; printing the batch closes the request and tells the adviser.
const REASON = { lost: 'Lost', damaged: 'Damaged' };
const BLOCKER_TEXT = {
  'not-in-class': 'No longer enrolled in the requested class', inactive: 'Learner is not active', 'no-lrn': 'No LRN on record',
  'not-printed': 'Card not printed for the current LRN',
};
export const qrMessage = (error, fallback) => (String(error?.code ?? '').startsWith('functions/') && error.code !== 'functions/internal' && error.message ? error.message : fallback);

// Approved requests that still need someone: out of the Saved batch, or no longer possible.
export const needsAction = (rows) => rows.filter((r) => !r.inBatch || r.blocker);

// Adds each selected request to the Saved batch in turn; one failing does not stop the rest.
// Names are taken first, because the list reloads afterwards.
export async function addSelectedToBatch(selected, nameOf, approve = approveQrReprint) {
  const names = new Map(selected.map((r) => [r.id, nameOf(r)]));
  let added = 0;
  const notAdded = [];
  for (const r of selected) {
    try {
      await approve(r.id);
      added += 1;
    } catch (failure) {
      notAdded.push({ id: r.id, text: `Not added: ${names.get(r.id)} — ${qrMessage(failure, 'please try again')}` });
    }
  }
  return { message: added === 0 ? '' : `${added} added to the Saved batch.`, notAdded };
}

// filter: the requests' status. readOnly: history, with no tick boxes, actions or suggestions.
// tick: { checked(r), onToggle(id) } for waiting rows.
export function QrRequestTable({ rows, filter, busy, readOnly = false, tick = null, onApprove, onDecline, label = 'QR requests' }) {
  const open = filter === 'pending' || filter === 'approved';
  const actions = !readOnly && open;
  const ticking = !readOnly && filter === 'pending' && !!tick;
  return (
    <div className="sims-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={S.thead}>
          {ticking && <th style={{ ...S.th, width: 1 }}><span className="sims-sr-only">Select</span></th>}
          <th style={S.th}>Name</th><th style={S.th}>LRN</th><th style={S.th}>Section</th><th style={S.th}>Reason</th>
          <th style={S.th}>Requested</th><th style={S.th}>{filter === 'declined' ? 'Decline reason' : 'Note'}</th>
          {actions && <th style={S.th}><span className="sims-sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{rows.map((r) => {
          const blocked = !readOnly && open && !!r.blocker;
          const batchLabel = filter === 'approved' && !blocked;
          return (
            <tr key={r.id}>
              {ticking && <td style={S.td}>
                <input type="checkbox" aria-label={`Select ${r.displayName}`} checked={tick.checked(r)}
                  disabled={blocked || busy} onChange={() => tick.onToggle(r.id)} />
              </td>}
              <td style={S.tdStrong}>
                {r.displayName}
                {(blocked || batchLabel) && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontWeight: 400 }}>
                    {blocked && <Badge tone="warning">Decline suggested</Badge>}
                    {blocked && <span style={{ color: T.inkMuted }}>{BLOCKER_TEXT[r.blocker] ?? 'Can no longer be met'}</span>}
                    {batchLabel && (r.inBatch ? <Badge tone="info">In saved batch</Badge> : <Badge tone="warning">Not in batch</Badge>)}
                  </div>
                )}
              </td>
              <td style={{ ...S.td, ...T.num }}>{r.lrn || '—'}</td>
              <td style={S.td}>{`Grade ${r.gradeLevel} - ${r.sectionName || '—'}`}</td>
              <td style={S.td}>{REASON[r.reason] ?? '—'}</td>
              <td style={S.td}>
                {r.requestedByName || '—'}
                {r.createdAt && <div style={{ color: T.inkMuted }}>{requestDate(r.createdAt)}</div>}
              </td>
              <td style={{ ...S.td, minWidth: 180, maxWidth: 320, overflowWrap: 'break-word' }}>{(filter === 'declined' ? r.declineReason : r.note) || '—'}</td>
              {actions && <td style={S.tdActions}>
                {filter === 'approved' && !r.blocker && !r.inBatch && <Btn variant="ghost" disabled={busy} onClick={() => onApprove(r)}>Add to batch again</Btn>}
                <Btn variant="ghost-danger" aria-label={`Decline the request for ${r.displayName}`} disabled={busy} onClick={() => onDecline(r)}>Decline</Btn>
              </td>}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function DeclineDialog({ request, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!reason.trim()) { setError('Tell the adviser why the request is declined.'); return; }
    setBusy(true); setError('');
    try { await declineQrReprint(request.id, reason.trim()); onDone('Request declined. The adviser was notified.'); }
    catch (failure) { setError(qrMessage(failure, 'The request could not be declined. Please try again.')); setBusy(false); }
  };
  return (
    <Modal title="Decline request?" onClose={onClose} dismissible={!busy}>
      <form onSubmit={submit} noValidate>
        <p className="sims-dialog-body">{`QR reprint for ${request.displayName}. The adviser sees this reason in the Parent App.`}</p>
        <Field label="Reason" error={error || undefined}>
          <textarea className="sims-input" rows={3} maxLength={QR_DECLINE_MAX} required value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <div className="sims-dialog-actions">
          <Btn type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant="danger" loading={busy}>Decline</Btn>
        </div>
      </form>
    </Modal>
  );
}

// pending: the waiting list IDCardsPage keeps for the tab count (administrators only); onChanged reloads it.
export default function QrRequestsTab({ pending, onChanged }) {
  const approved = useRequestList(listQrReprintRequests, 'approved');
  const attention = useMemo(() => needsAction(approved.requests), [approved.requests]);
  const rows = pending.requests;
  const tickable = useMemo(() => rows.filter((r) => !r.blocker), [rows]);
  const [picked, setPicked] = useState(() => new Set());
  // Derived from the live list, so a request handled elsewhere drops out of the selection.
  const selected = useMemo(() => tickable.filter((r) => picked.has(r.id)), [tickable, picked]);
  const allSelected = tickable.length > 0 && selected.length === tickable.length;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [notAdded, setNotAdded] = useState([]);
  const [declining, setDeclining] = useState(null);

  const reloadAll = () => { onChanged?.(); approved.reload(); };
  const clearMessages = () => { setNotice(''); setNotAdded([]); };
  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const decline = (r) => { clearMessages(); setDeclining(r); };
  const addSelected = async () => {
    if (busy) return;
    setBusy(true); clearMessages();
    try {
      const result = await addSelectedToBatch(selected, (r) => r.displayName);
      setNotice(result.message);
      setNotAdded(result.notAdded);
    } finally { setBusy(false); reloadAll(); }
  };
  const addAgain = async (r) => {
    setBusy(true); clearMessages();
    try { await approveQrReprint(r.id); setNotice(`${r.displayName} was added to the Saved batch again.`); }
    catch (failure) { setNotice(qrMessage(failure, 'The request could not be added to the batch. Please try again.')); }
    finally { setBusy(false); reloadAll(); }
  };

  return (
    <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>
          Adding a learner to the Saved batch approves the request. Printing the batch closes it and tells the adviser.
        </p>
        {notice && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{notice}</p>}
        {notAdded.length > 0 && (
          <ul role="alert" style={{ listStyle: 'none', margin: '0 0 8px', padding: 0, fontSize: 13 }}>
            {notAdded.map(({ id, text }) => <li key={id} style={{ padding: '2px 0' }}>{text}</li>)}
          </ul>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn variant="ghost" disabled={busy || tickable.length === 0}
            onClick={() => setPicked(allSelected ? new Set() : new Set(tickable.map((r) => r.id)))}>{allSelected ? 'Clear selection' : 'Select all'}</Btn>
          <Btn loading={busy} disabled={selected.length === 0} onClick={addSelected}>{`Add to Saved batch (${selected.length})`}</Btn>
        </div>
        <TruncatedNote list={pending} />
      </Card>

      <RequestListState list={pending} empty={['No reprint requests waiting', 'QR reprint requests from class advisers appear here.']}>
        <QrRequestTable rows={rows} filter="pending" busy={busy} label="Reprint requests"
          tick={{ checked: (r) => selected.includes(r), onToggle: toggle }} onDecline={decline} />
      </RequestListState>

      {approved.error && (
        <Card style={{ padding: 20, marginBottom: 16 }}>
          <p role="alert" className="sims-feedback">Could not load the approved requests.</p>
          <Btn variant="ghost" onClick={() => approved.reload()}>Try again</Btn>
        </Card>
      )}
      {attention.length > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <h2 style={{ margin: 0, padding: '16px 20px 4px', fontSize: 14, fontWeight: 600 }}>Approved: needs action</h2>
          <QrRequestTable rows={attention} filter="approved" busy={busy} label="Approved: needs action" onApprove={addAgain} onDecline={decline} />
        </Card>
      )}
      {declining && (
        <DeclineDialog request={declining} onClose={() => setDeclining(null)}
          onDone={(text) => { setDeclining(null); setNotice(text); reloadAll(); }} />
      )}
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/pages/idCards/QrRequestsTab.test.js`
Expected: PASS (13 tests). `IDCardsPage.jsx` still renders `<QrRequestsTab />` without props until Task 9; that path is not rendered by any test before then.

- [ ] **Step 5: Commit**

```bash
git add src/pages/idCards/QrRequestsTab.jsx src/pages/idCards/QrRequestsTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): Reprint requests with Select all and Approved: needs action

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: QR request history

**Files:**
- Create: `src/pages/idCards/QrHistoryTab.jsx`
- Test: `src/pages/idCards/QrHistoryTab.test.js`

**Interfaces:**
- Consumes: `QrRequestTable` with `readOnly` (Task 6); `useRequestList`, `RequestListState`, `StatusFilter`, `TruncatedNote` (Task 2); `listQrReprintRequests(status)`.
- Produces: `<QrHistoryTab />`.

- [ ] **Step 1: Write the failing test**

Create `src/pages/idCards/QrHistoryTab.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));

import QrHistoryTab from './QrHistoryTab.jsx';

describe('QR request history', () => {
  it('starts with Approved and offers Printed and Declined, with no actions', () => {
    const html = renderToStaticMarkup(React.createElement(QrHistoryTab));
    expect([...html.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Approved: in Saved batch', 'Printed', 'Declined']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Approved: in Saved batch</);
    expect(html).toContain('Loading requests…');
    expect(html).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pages/idCards/QrHistoryTab.test.js`
Expected: FAIL, because `./QrHistoryTab.jsx` does not exist.

- [ ] **Step 3: Write the tab**

Create `src/pages/idCards/QrHistoryTab.jsx`:

```jsx
import { useState } from 'react';
import { Card } from '../../components/ui.jsx';
import { listQrReprintRequests } from '../../data/qrReprints.js';
import { T } from '../../styles.js';
import { QrRequestTable } from './QrRequestsTab.jsx';
import { RequestListState, StatusFilter, TruncatedNote } from './RequestParts.jsx';
import { useRequestList } from './useRequestList.js';

const FILTERS = [['approved', 'Approved: in Saved batch'], ['printed', 'Printed'], ['declined', 'Declined']];
const EMPTY = {
  approved: ['No approved requests', 'Approved requests wait here until their cards are printed.'],
  printed: ['No printed requests yet', 'Requests closed by printing this school year appear here.'],
  declined: ['No declined requests', 'Requests declined this school year appear here.'],
};

// Official QR ID › Request history (spec 2026-12-12): read-only. Approved requests that need action are
// handled on Reprint requests.
export default function QrHistoryTab() {
  const [filter, setFilter] = useState('approved');
  const list = useRequestList(listQrReprintRequests, filter);
  return (
    <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <StatusFilter filters={FILTERS} value={filter} onChange={setFilter} />
        <TruncatedNote list={list} />
      </Card>
      <RequestListState list={list} empty={EMPTY[filter]}>
        <QrRequestTable rows={list.requests} filter={filter} busy={false} readOnly label="Request history" />
      </RequestListState>
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/pages/idCards/QrHistoryTab.test.js`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add src/pages/idCards/QrHistoryTab.jsx src/pages/idCards/QrHistoryTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): request history for QR reprints

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Wording in Print by section, New learners and the batch log

**Files:**
- Modify: `src/pages/idCards/TempPassesTab.jsx`, `src/pages/idCards/TempPassesTab.test.js`
- Modify: `src/pages/idCards/RecentlyApprovedTab.jsx`, `src/pages/idCards/RecentlyApprovedTab.test.js`
- Modify: `src/lib/idCardBatchLog.js`, `src/lib/idCardBatchLog.test.js`

**Interfaces:** wording only; no signature changes.

- [ ] **Step 1: Update the tests to the new wording**

In `src/pages/idCards/TempPassesTab.test.js`:
- in `leaves a learner whose adviser will print to the approval`, change `>Waiting for approval<` to `>In To approve<` and `expect(html).not.toContain('>Requested<');` to `expect(html).not.toContain('>In To print<');`;
- in `marks learners with a waiting request`, change all three `>Requested<` to `>In To print<`;
- in the `holds printing back…` table, change `'More than 200 requests are waiting. A learner with a waiting request is printed from Requests.'` to `'More than 200 requests are waiting. A learner with a waiting request is handled in To approve or To print.'`.

In `src/pages/idCards/RecentlyApprovedTab.test.js`, add to the end of `lists an approved learner by section with who approved them, ready to select`:

```js
    expect(html).toContain('New learners whose add request was approved. They need their first card.');
```

In `src/lib/idCardBatchLog.test.js`, change `'via Recently approved · approved by CLEO · asked by AVA · Reprint'` to `'via New learners · approved by CLEO · asked by AVA · Reprint'`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pages/idCards/TempPassesTab.test.js src/pages/idCards/RecentlyApprovedTab.test.js src/lib/idCardBatchLog.test.js`
Expected: FAIL on the changed strings.

- [ ] **Step 3: Change the wording**

In `src/pages/idCards/TempPassesTab.jsx`:
- change the comment `// The adviser prints these once approved in Requests; printing one here would bypass that.` to `// The adviser prints these once approved in To approve; printing one here would bypass that.`;
- change the comment `// prepared through it, and "Mark as printed" then closes it, exactly as in the Requests tab.` to `// prepared through it, and "Mark as printed" then closes it, exactly as in To print.`;
- change `More than 200 requests are waiting. A learner with a waiting request is printed from Requests.` to `More than 200 requests are waiting. A learner with a waiting request is handled in To approve or To print.`;
- change `{awaitsApproval(student.id) ? 'Waiting for approval' : 'Requested'}` to `{awaitsApproval(student.id) ? 'In To approve' : 'In To print'}`.

In `src/pages/idCards/RecentlyApprovedTab.jsx`:
- change the comment `// New learners whose add request was approved, waiting for their first card (plan 2026-10-30).` to `// New learners (was Recently approved): add request approved, waiting for their first card (plan 2026-10-30).`;
- in the main return, right after `<div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>`, add:

```jsx
        <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>New learners whose add request was approved. They need their first card.</p>
```

- in the Dismiss confirmation, change `` `Remove ${plural(chosenIds.length, 'learner', 'learners')} from Recently approved? …` `` to `` `Remove ${plural(chosenIds.length, 'learner', 'learners')} from New learners? Their cards are not printed and they are not added to the saved batch.` ``.

In `src/lib/idCardBatchLog.js`, change `approved: 'via Recently approved'` to `approved: 'via New learners'`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pages/idCards src/lib`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/idCards/TempPassesTab.jsx src/pages/idCards/TempPassesTab.test.js src/pages/idCards/RecentlyApprovedTab.jsx src/pages/idCards/RecentlyApprovedTab.test.js src/lib/idCardBatchLog.js src/lib/idCardBatchLog.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): new tab names in Print by section, New learners and the batch log

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The reorganized page

**Files:**
- Modify: `src/pages/IDCardsPage.jsx`
- Create: `src/pages/IDCardsPage.test.js`
- Modify: `src/pages/idCards/TempPassesTab.test.js` (remove the page tests), `src/lib/idCardQueue.js`, `src/lib/idCardQueue.test.js`
- Delete: `src/pages/idCards/PassRequestsTab.jsx`, `src/pages/idCards/PassRequestsTab.test.js`

**Interfaces:**
- Consumes: everything from Tasks 1–7; `RequestSwitch` (`me`, `settings`, `loading`, `error`); `SegmentCount` from `src/components/GradePills.jsx`.
- Produces: `IDCardsPage({ me, schoolYear })` (default export; the `requestsTabLabel` export is removed).

- [ ] **Step 1: Write the failing test**

Create `src/pages/IDCardsPage.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ settings: null, subscribed: [], approved: [] }));
vi.mock('../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../data/tempPasses.js', () => ({
  issueTempPasses: vi.fn(), revokeTempPass: vi.fn(), listTempPassRequests: vi.fn(() => new Promise(() => {})),
  fulfilTempPassRequests: vi.fn(), markTempPassRequestsPrinted: vi.fn(), declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn(),
}));
vi.mock('../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));
vi.mock('../data/photos.js', () => ({ getStudentPhoto: vi.fn(), photoDataUrl: vi.fn() }));
vi.mock('../data/idCards.js', () => ({ markIdCardsPrinted: vi.fn(), addToIdCardBatch: vi.fn(), removeFromIdCardBatch: vi.fn(), clearIdCardBatch: vi.fn(), markBatchPrinted: vi.fn(), addApprovedToBatch: vi.fn(), dismissApproved: vi.fn() }));
vi.mock('../hooks/useCollection.js', () => ({
  useDocResource: () => ({ data: fixture.settings, loading: false, error: null }),
  useCollectionResource: (path) => { fixture.subscribed.push(['all', path]); return { data: [], loading: false, error: null }; },
  useSchoolYearEnrollments: () => { fixture.subscribed.push(['all', 'enrollments']); return { data: [], loading: false, error: null }; },
  useStaffCollectionResource: (path, { me }) => { fixture.subscribed.push(['staff', path, me?.role]); return { data: [], loading: false, error: null }; },
  useSharedQueryResource: (key) => { fixture.subscribed.push(['query', key]); return { data: key === 'id_card_approved|all' ? fixture.approved : [], loading: false, error: null }; },
}));

import IDCardsPage from './IDCardsPage.jsx';

const h = React.createElement;
const page = (me) => renderToStaticMarkup(h(IDCardsPage, { me, schoolYear: '2026-2027' }));
const tabs = (html) => [...html.matchAll(/role="tab"[^>]*>([^<]*)</g)].map((m) => m[1]);
const selected = (html) => html.match(/role="tab"[^>]*aria-selected="true"[^>]*>([^<]*)</)?.[1];
const glc = { role: 'glc', gradeLevel: 8 };
let saved = '';

beforeEach(() => {
  fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' };
  fixture.subscribed = [];
  fixture.approved = [];
  saved = '';
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

describe('ID Cards page', () => {
  it('gives administrators the card type switch and opens To approve', () => {
    const html = page({ role: 'admin' });
    expect(html).toContain('aria-label="Card type"');
    expect(html).toMatch(/aria-pressed="false"[^>]*>Official QR ID</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Temporary pass</);
    expect(tabs(html)).toEqual(['To approve', 'To print', 'Print by section', 'Request history']);
    expect(selected(html)).toBe('To approve');
  });
  it('opens the official QR tabs for a browser that saved QR requests, with the new learners count', () => {
    saved = 'qr';
    fixture.approved = [{ id: 'a' }, { id: 'b' }];
    const html = page({ role: 'admin' });
    expect(tabs(html)).toEqual(['Reprint requests', 'New learners · 2', 'Saved batch', 'Print by section', 'Request history']);
    expect(selected(html)).toBe('Reprint requests');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Official QR ID<span class="sims-segment-count">/);
    expect(html).not.toContain('Adviser requests:');
  });
  it.each([
    [glc, ['To approve', 'To print', 'Print by section', 'Request history'], 'To approve'],
    [{ role: 'logistic' }, ['To print', 'Print by section', 'Request history'], 'To print'],
  ])('gives %o the temporary pass tabs only, from staff-scoped queries', (me, expected, landing) => {
    const html = page(me);
    expect(html).not.toContain('aria-label="Card type"');
    expect(tabs(html)).toEqual(expected);
    expect(selected(html)).toBe(landing);
    expect(fixture.subscribed.filter(([kind]) => kind === 'all')).toEqual([]);
    const staff = fixture.subscribed.filter(([kind]) => kind === 'staff');
    expect(staff.map(([, path]) => path).sort()).toEqual(['enrollments', 'sections', 'students', 'temp_passes']);
    expect(staff.every(([, , role]) => role === me.role)).toBe(true);
    // Only administrators may read the New learners collection.
    expect(fixture.subscribed.filter(([kind]) => kind === 'query')).toEqual([['query', 'id_card_approved|none']]);
  });
  it('opens a coordinator on To approve even when the browser saved an official card tab', () => {
    saved = 'qr-batch';
    expect(selected(page(glc))).toBe('To approve');
  });
  it('shows the adviser request switch above the temporary pass tabs', () => {
    fixture.settings = { ...fixture.settings, passRequestsEnabled: false };
    const html = page({ role: 'admin' });
    expect(html).toContain('>Adviser requests: Off<');
    expect(html.indexOf('Adviser requests: Off')).toBeLessThan(html.indexOf('role="tablist"'));
    expect(page({ role: 'logistic' })).toContain('>Adviser requests: Off<');
  });
  it('gives an academic coordinator no ID card tabs', () => {
    const html = page({ role: 'jhs_coord' });
    expect(tabs(html)).toEqual([]);
    expect(html).toContain('ID cards and temporary passes are handled by administrators, grade level coordinators and logistic operators.');
    expect(fixture.subscribed).toEqual([['query', 'id_card_approved|none']]);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pages/IDCardsPage.test.js`
Expected: FAIL. The page still shows the six old tabs and has no card type switch.

- [ ] **Step 3: Rewrite the page**

Replace the whole of `src/pages/IDCardsPage.jsx` with:

```jsx
import { useState } from 'react';
import { collection, query } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useCollectionResource, useDocResource, useSchoolYearEnrollments, useSharedQueryResource, useStaffCollectionResource } from '../hooks/useCollection.js';
import { ResourceState } from '../components/ui.jsx';
import { SegmentCount } from '../components/GradePills.jsx';
import { listTempPassRequests } from '../data/tempPasses.js';
import { listQrReprintRequests } from '../data/qrReprints.js';
import { countLabel, countText, groupCount, groupOf, idCardGroups, landingTab, splitWaiting, tabKeys, waitingLists } from '../lib/idCardTabs.js';
import { S } from '../styles.js';
import BySectionTab from './idCards/BySectionTab.jsx';
import SavedBatchTab from './idCards/SavedBatchTab.jsx';
import RecentlyApprovedTab from './idCards/RecentlyApprovedTab.jsx';
import TempPassesTab from './idCards/TempPassesTab.jsx';
import QrRequestsTab from './idCards/QrRequestsTab.jsx';
import QrHistoryTab from './idCards/QrHistoryTab.jsx';
import PassApproveTab from './idCards/PassApproveTab.jsx';
import PassPrintTab from './idCards/PassPrintTab.jsx';
import PassHistoryTab from './idCards/PassHistoryTab.jsx';
import RequestSwitch from './idCards/RequestSwitch.jsx';
import { useRequestList } from './idCards/useRequestList.js';

const STORAGE = 'sims.idCards.tab';
const readSaved = () => { try { return localStorage.getItem(STORAGE) ?? ''; } catch { return ''; } };

// Official cards: administrators only, from the whole-school collections.
function OfficialCardsPanel({ tab, me, schoolYear, approvedResource }) {
  const sectionsResource = useCollectionResource('sections');
  const enrollmentsResource = useSchoolYearEnrollments(schoolYear);
  const studentsResource = useCollectionResource('students');
  const batchResource = useCollectionResource('id_card_batch');
  const resources = [sectionsResource, enrollmentsResource, studentsResource];
  if (resources.some(r => r.loading || r.error)) return <ResourceState resources={resources}/>;
  const data = { me, schoolYear, sections: sectionsResource.data, enrollments: enrollmentsResource.data, students: studentsResource.data };
  return tab === 'qr-section' ? <BySectionTab {...data} />
    : tab === 'qr-batch' ? <ResourceState resources={[batchResource]}><SavedBatchTab {...data} batchDocs={batchResource.data} /></ResourceState>
    : <ResourceState resources={[approvedResource]}><RecentlyApprovedTab {...data} approvedDocs={approvedResource.data} /></ResourceState>;
}

// The temporary pass tabs read through the staff-scoped queries, so a grade level coordinator never asks
// for rows outside their grade and a logistic operator reads only sections, enrollments, learners and
// passes (plus settings/app in the tabs).
function PassesPanel({ tab, me, schoolYear, pending }) {
  const scope = { me, schoolYear };
  const resources = [
    useStaffCollectionResource('sections', scope),
    useStaffCollectionResource('enrollments', scope),
    useStaffCollectionResource('students', scope),
    useStaffCollectionResource('temp_passes', scope),
  ];
  if (resources.some(r => r.loading || r.error)) return <ResourceState resources={resources}/>;
  const [sections, enrollments, students, passes] = resources.map(r => r.data);
  const data = { me, schoolYear, sections, enrollments, students, passes, pending, onRequestsChanged: pending.reload };
  return tab === 'pass-approve' ? <PassApproveTab {...data} />
    : tab === 'pass-print' ? <PassPrintTab {...data} />
    : tab === 'pass-history' ? <PassHistoryTab {...data} />
    : <TempPassesTab {...data} />;
}

// Whether advisers can send requests sits above every temporary pass tab: it covers both kinds.
function PassGroupHeader({ me }) {
  const settings = useDocResource('settings/app');
  return <div className="id-cards-controls"><RequestSwitch me={me} settings={settings.data} loading={settings.loading} error={settings.error} /></div>;
}

// ID Cards (spec 2026-12-12): Official QR ID and Temporary pass, one tab per step, with waiting counts.
export default function IDCardsPage({ me, schoolYear }) {
  const groups = idCardGroups(me);
  const keys = tabKeys(groups);
  const loads = waitingLists(me);
  // The count on New learners. Only administrators may read this collection.
  const approvedResource = useSharedQueryResource(loads.qr ? 'id_card_approved|all' : 'id_card_approved|none',
    () => (loads.qr ? query(collection(db, 'id_card_approved')) : null));
  // Waiting requests: counted on the tabs and shared by the tabs that act on them.
  const pending = useRequestList(listTempPassRequests, 'pending', loads.passes);
  // The server lists QR reprint requests for administrators only, so no one else asks.
  const qrPending = useRequestList(listQrReprintRequests, 'pending', loads.qr);
  const [chosen, setChosen] = useState(() => landingTab(readSaved(), me));
  const tab = keys.includes(chosen) ? chosen : landingTab('', me);
  const group = groupOf(groups, tab);
  const { toApprove, toPrint } = splitWaiting(pending.requests);
  const counts = {
    qrWaiting: { count: qrPending.requests.length, truncated: qrPending.truncated, failed: !!qrPending.error },
    newLearners: { count: approvedResource.data.length, truncated: false, failed: !!approvedResource.error },
    toApprove: { count: toApprove.length, truncated: pending.truncated, failed: !!pending.error },
    toPrint: { count: toPrint.length, truncated: pending.truncated, failed: !!pending.error },
  };
  const setTab = (next) => {
    setChosen(next);
    // Each list is fresh when its tab opens; Print by section routes learners with a waiting request through it.
    if (next.startsWith('pass-') && loads.passes) pending.reload();
    if (next === 'qr-requests' && loads.qr) qrPending.reload();
    try { localStorage.setItem(STORAGE, next); } catch { /* the tab still switches without storage */ }
  };

  if (!group) {
    return (
      <div>
        <div className="id-cards-heading" style={S.plate}><h1 style={S.h1}>ID Cards</h1></div>
        <p role="status">ID cards and temporary passes are handled by administrators, grade level coordinators and logistic operators.</p>
      </div>
    );
  }

  const tabs = group.tabs;
  return (
    <div>
      <div className="id-cards-heading" style={S.plate}>
        <h1 style={S.h1}>ID Cards</h1>
      </div>

      {groups.length > 1 && (
        <div role="group" aria-label="Card type" className="sims-segmented id-cards-controls" style={{ marginBottom: 12 }}>
          {groups.map((g) => {
            const total = groupCount(g, counts);
            const text = countText(total.count, total.truncated);
            return (
              <button key={g.key} type="button" className="sims-segment" aria-pressed={g.key === group.key} onClick={() => setTab(g.tabs[0].key)}>
                {g.label}{text && <SegmentCount count={text} />}
              </button>
            );
          })}
        </div>
      )}

      {group.key === 'pass' && <PassGroupHeader me={me} />}

      <div className="id-cards-controls sims-tabs" role="tablist" aria-label={group.label} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 18 }}>
        {tabs.map((t) => {
          const active = tab === t.key;
          const c = (t.count && counts[t.count]) || {};
          return <button key={t.key} role="tab" className="sims-tab" id={`id-cards-tab-${t.key}`}
            aria-selected={active} aria-controls={`id-cards-panel-${t.key}`} tabIndex={active ? 0 : -1}
            onClick={() => setTab(t.key)} onKeyDown={event => {
              const index = tabs.findIndex((x) => x.key === t.key);
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
                event.key === 'ArrowRight' ? (index + 1) % tabs.length :
                event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length : null;
              if (next === null) return;
              event.preventDefault(); setTab(tabs[next].key);
              document.getElementById(`id-cards-tab-${tabs[next].key}`)?.focus();
            }}>{countLabel(t.label, c.count, c.truncated, c.failed)}</button>;
        })}
      </div>

      <div key={tab} role="tabpanel" id={`id-cards-panel-${tab}`} aria-labelledby={`id-cards-tab-${tab}`} className="sims-page-transition">
        {tab === 'qr-requests' ? <QrRequestsTab pending={qrPending} onChanged={qrPending.reload} />
          : tab === 'qr-history' ? <QrHistoryTab />
          : group.key === 'pass' ? <PassesPanel tab={tab} me={me} schoolYear={schoolYear} pending={pending} />
          : <OfficialCardsPanel tab={tab} me={me} schoolYear={schoolYear} approvedResource={approvedResource} />}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Remove what the page no longer uses**

- Delete `src/pages/idCards/PassRequestsTab.jsx` and `src/pages/idCards/PassRequestsTab.test.js` (`git rm`). Their behaviour is covered by `PassApproveTab.test.js`, `PassPrintTab.test.js`, `PassHistoryTab.test.js`, `PassRequestTable.test.js` and `IDCardsPage.test.js`; the request switch by `RequestSwitch.test.js` and `IDCardsPage.test.js`.
- In `src/pages/idCards/TempPassesTab.test.js`, delete the line `import IDCardsPage, { requestsTabLabel } from '../IDCardsPage.jsx';` and the whole `describe('ID Cards page', …)` block at the end (now in `src/pages/IDCardsPage.test.js`). Leave the file's mocks as they are.
- In `src/lib/idCardQueue.js`, delete the line `export const approvedTabLabel = (n) => (n > 0 ? \`Recently approved · ${n}\` : 'Recently approved');`.
- In `src/lib/idCardQueue.test.js`, remove `approvedTabLabel, ` from the import list and delete the whole `describe('approvedTabLabel', …)` block.

Then check nothing still refers to the removed names:

Run: `git grep -n "PassRequestsTab\|requestsTabLabel\|approvedTabLabel\|usePassRequestList" -- src tests`
Expected: no output.

- [ ] **Step 5: Run every SIMS test**

Run: `npx vitest run`
Expected: PASS, including `src/pages/IDCardsPage.test.js` (7 tests).

- [ ] **Step 6: Commit**

```bash
git add -A src/pages/IDCardsPage.jsx src/pages/IDCardsPage.test.js src/pages/idCards/TempPassesTab.test.js src/lib/idCardQueue.js src/lib/idCardQueue.test.js src/pages/idCards/PassRequestsTab.jsx src/pages/idCards/PassRequestsTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): ID Cards in two groups with tabs by step and waiting counts

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Synthetic preview and browser check

**Files:**
- Create: `tests/browser/id-cards.config.mjs`, `tests/browser/id-cards.html`, `tests/browser/id-cards.jsx`, `tests/browser/id-cards-fixture.js`
- Modify: `tests/browser/README.md`

**Interfaces:**
- Consumes: `tests/browser/registrar.config.mjs` (base config: stubs `src/firebase.js` and every `src/data/*.js` module it is not told otherwise about); `IDCardsPage`.
- Produces: a preview at `http://127.0.0.1:5194/tests/browser/id-cards.html` with `?me=admin|glc|logistic`, `?fail=qr`, `?theme=dark`.

- [ ] **Step 1: Write the preview config**

Create `tests/browser/id-cards.config.mjs`:

```js
import base from './registrar.config.mjs';

// The real ID Cards page against the in-memory backend in id-cards-fixture.js. Every other data module
// is stubbed by the base config; nothing reaches production services.
const FIXTURE = '/tests/browser/id-cards-fixture.js';
export default {
  ...base,
  plugins: [{
    name: 'id-cards-fixture', enforce: 'pre',
    load(id) {
      const path = id.replaceAll('\\', '/');
      if (path.endsWith('/src/hooks/useCollection.js')) {
        return `export { useCollectionResource, useDocResource, useSchoolYearEnrollments, useSharedQueryResource, useStaffCollectionResource } from "${FIXTURE}";`;
      }
      if (path.endsWith('/src/data/tempPasses.js')) {
        return `export { issueTempPasses, revokeTempPass, listTempPassRequests, fulfilTempPassRequests, markTempPassRequestsPrinted, declineTempPassRequest, approveTempPassRequests } from "${FIXTURE}";`;
      }
      if (path.endsWith('/src/data/qrReprints.js')) return `export { listQrReprintRequests, approveQrReprint, declineQrReprint } from "${FIXTURE}";`;
    },
  }, ...base.plugins],
  server: { ...base.server, port: 5194 },
  cacheDir: '.superpowers/vite-id-cards',
};
```

- [ ] **Step 2: Write the page and its entry**

Create `tests/browser/id-cards.html`:

```html
<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ID Cards - synthetic preview</title></head>
<body><main class="sims-ui" id="root"></main><script type="module" src="/tests/browser/id-cards.jsx"></script></body></html>
```

Create `tests/browser/id-cards.jsx`:

```jsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/shared/theme/theme.css';
import '/src/registrar.css';
import IDCardsPage from '/src/pages/IDCardsPage.jsx';

// ?me=admin (default) | glc | logistic   ?fail=qr   ?theme=dark
const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.documentElement.dataset.theme = 'dark';
document.body.style.margin = '0';

const PEOPLE = {
  admin: { role: 'admin', uid: 'synthetic-admin', email: 'admin@example.test' },
  glc: { role: 'glc', gradeLevel: 8, uid: 'synthetic-glc', email: 'glc@example.test' },
  logistic: { role: 'logistic', uid: 'synthetic-logistic', email: 'logistic@example.test' },
};
const me = PEOPLE[params.get('me')] ?? PEOPLE.admin;
// The fixture lists only the coordinator's grade, as the server does.
window.previewMe = me;

const host = document.getElementById('root');
Object.assign(host.style, { minHeight: '100dvh', padding: '24px', background: 'var(--t-canvas)' });
createRoot(host).render(<div id="sims-main" style={{ maxWidth: 1100, margin: '0 auto' }}><IDCardsPage me={me} schoolYear="2026-2027" /></div>);
```

- [ ] **Step 3: Write the in-memory backend**

Create `tests/browser/id-cards-fixture.js`:

```js
// Synthetic backend for the ID Cards page preview (tests/browser/id-cards.html). Everything lives in
// memory and lasts until the page reloads; nothing here reaches production services.
// ?fail=qr makes the QR reprint list fail. Approving Angelica Garcia's QR reprint always fails.
const YEAR = '2026-2027';
const params = new URLSearchParams(location.search);
const delay = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (code, message) => Object.assign(new Error(message), { code: `functions/${code}` });
const copy = (rows) => rows.map((r) => ({ ...r }));

const sections = [
  { id: 'g7-rizal', name: 'Rizal', gradeLevel: 7, schoolYear: YEAR },
  { id: 'g8-luna', name: 'Luna', gradeLevel: 8, schoolYear: YEAR },
];
const NAMES = [['Dela Cruz', 'Juan'], ['Santos', 'Maria'], ['Reyes', 'Jose'], ['Garcia', 'Angelica'],
  ['Bautista', 'Mark'], ['Ramos', 'Katrina'], ['Aquino', 'Paolo'], ['Mendoza', 'Ana']];
const students = NAMES.map(([lastName, firstName], i) => ({ id: `s${i + 1}`, lastName, firstName, sex: i % 2 ? 'F' : 'M', status: 'active',
  lrn: String(100000000001 + i), photo: i % 3 ? { path: `student_photos/s${i + 1}.jpg` } : null }));
// s1–s4 in Grade 7 Rizal, s5–s8 in Grade 8 Luna.
const enrollments = students.map((s, i) => ({ id: `${s.id}_${YEAR}`, studentId: s.id, sectionId: i < 4 ? 'g7-rizal' : 'g8-luna',
  gradeLevel: i < 4 ? 7 : 8, schoolYear: YEAR, status: 'enrolled' }));
const settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV', passRequestsEnabled: true };
const approvedDocs = [{ id: 's8', approvedByName: 'Cleo Curriculum', requestId: 'R-s8', schoolYear: YEAR, approvedAt: null }];
const collections = { sections, students, enrollments, id_card_batch: [], temp_passes: [] };

const request = (id, studentId, over) => {
  const s = students.find((x) => x.id === studentId);
  const section = sections.find((x) => x.id === enrollments.find((e) => e.studentId === studentId).sectionId);
  return { id, studentId, displayName: `${s.firstName} ${s.lastName}`, lrn: s.lrn, sectionId: section.id, sectionName: section.name,
    gradeLevel: section.gradeLevel, reason: 'new', note: '', requestedByName: 'Ava Adviser', createdAt: Date.UTC(2026, 11, 10, 1),
    status: 'pending', blocker: null, ...over };
};
const passRequests = [
  request('p1', 's1', { method: 'self' }),
  request('p2', 's2', { method: 'self', reason: 'lost' }),
  request('p3', 's3', { method: 'self', blocker: 'official-printed' }),
  request('p4', 's5', { method: 'self', note: 'New transferee' }),
  request('p5', 's4', { method: 'office', reason: 'lost', note: 'Lost on the bus' }),
  request('p6', 's6', { method: 'office' }),
  request('p7', 's7', { method: 'office', status: 'printed' }),
  request('p8', 's8', { method: 'self', status: 'approved' }),
  request('p9', 's2', { method: 'office', status: 'declined' }),
].map((r) => ({ ...r, hasPhoto: !!students.find((s) => s.id === r.studentId).photo, prepared: false }));
const qrRequests = [
  request('q1', 's1', { reason: 'lost' }),
  request('q2', 's4', { reason: 'damaged' }),
  request('q3', 's6', { reason: 'lost', blocker: 'not-printed' }),
  request('q4', 's7', { reason: 'lost', status: 'approved', inBatch: false }),
  request('q5', 's8', { reason: 'damaged', status: 'approved', inBatch: true }),
  request('q6', 's5', { reason: 'lost', status: 'declined', declineReason: 'Card found' }),
  request('q7', 's3', { reason: 'damaged', status: 'printed' }),
].map((r) => ({ inBatch: false, declineReason: '', ...r }));

// A grade level coordinator sees only their grade, as on the server.
const visible = (r) => { const me = window.previewMe; return me?.role !== 'glc' || Number(me.gradeLevel) === r.gradeLevel; };

// src/hooks/useCollection.js
const resource = (data) => ({ data, loading: false, error: null, retry() {} });
export const useCollectionResource = (path) => resource(collections[path] ?? []);
export const useStaffCollectionResource = (path) => resource(collections[path] ?? []);
export const useSchoolYearEnrollments = (schoolYear) => resource(enrollments.filter((e) => e.schoolYear === schoolYear));
export const useDocResource = (path) => resource(path === 'settings/app' ? settings : null);
export const useSharedQueryResource = (key) => resource(key === 'id_card_approved|all' ? approvedDocs : []);

// src/data/tempPasses.js
export async function listTempPassRequests(status) {
  await delay();
  return { requests: copy(passRequests.filter((r) => r.status === status && visible(r))), truncated: false };
}
export async function approveTempPassRequests(requestIds) {
  await delay();
  const approved = [];
  const skipped = [];
  for (const requestId of requestIds) {
    const r = passRequests.find((x) => x.id === requestId);
    if (!r || r.status !== 'pending' || r.method !== 'self') skipped.push({ requestId, studentId: r?.studentId ?? '', reason: 'not-pending' });
    else if (r.blocker) skipped.push({ requestId, studentId: r.studentId, reason: r.blocker });
    else { r.status = 'approved'; approved.push({ requestId, studentId: r.studentId }); }
  }
  return { approved, skipped };
}
export async function declineTempPassRequest(requestId) {
  await delay();
  const r = passRequests.find((x) => x.id === requestId);
  if (!r || r.status !== 'pending') throw fail('failed-precondition', 'This request is no longer waiting.');
  r.status = 'declined';
  return { ok: true };
}
const notInPreview = async () => { await delay(); throw fail('unavailable', 'Printing is not available in this preview.'); };
export const issueTempPasses = notInPreview;
export const revokeTempPass = notInPreview;
export const fulfilTempPassRequests = notInPreview;
export const markTempPassRequestsPrinted = notInPreview;

// src/data/qrReprints.js
export async function listQrReprintRequests(status) {
  await delay();
  if (params.get('fail') === 'qr') throw fail('unavailable', 'Synthetic failure');
  return { requests: copy(qrRequests.filter((r) => r.status === status)), truncated: false };
}
export async function approveQrReprint(requestId) {
  await delay();
  if (requestId === 'q2') throw fail('failed-precondition', 'The card for this LRN was never printed.');
  const r = qrRequests.find((x) => x.id === requestId);
  if (!r || !['pending', 'approved'].includes(r.status)) throw fail('failed-precondition', 'This request is no longer open.');
  r.status = 'approved';
  r.inBatch = true;
  return { ok: true };
}
export async function declineQrReprint(requestId, reason) {
  await delay();
  const r = qrRequests.find((x) => x.id === requestId);
  if (!r || !['pending', 'approved'].includes(r.status)) throw fail('failed-precondition', 'This request is no longer open.');
  r.status = 'declined';
  r.declineReason = reason;
  r.inBatch = false;
  return { ok: true };
}
```

- [ ] **Step 4: Document the preview**

Append to `tests/browser/README.md`:

````markdown
## ID Cards page

```powershell
npm exec vite -- --config tests/browser/id-cards.config.mjs
```

Open http://127.0.0.1:5194/tests/browser/id-cards.html for an administrator, or add `?me=glc` (Grade 8
Grade Level Coordinator) or `?me=logistic`. Add `fail=qr` to make the QR reprint list fail and
`theme=dark` for dark mode. The real page runs against an in-memory backend (`id-cards-fixture.js`):
adviser-print and office-print pass requests, QR reprint requests (adding Angelica Garcia to the batch
always fails) and one new learner. Changes last until the page reloads. Preparing and printing passes is
not available here. It never calls production services.
````

- [ ] **Step 5: Start the preview and check it in the browser pane**

Start the server in the background (note its process id; stop only that process when done):

```powershell
npm exec vite -- --config tests/browser/id-cards.config.mjs
```

Open http://127.0.0.1:5194/tests/browser/id-cards.html in the browser pane. Check each item; read the page with `get_page_text` or `read_page` and take a screenshot where layout matters.

Administrator (no query string; clear `sims.idCards.tab` from localStorage first):
1. The switch reads `Official QR ID 4` and `Temporary pass 6`; `Temporary pass` is selected. Tabs: `To approve · 4`, `To print · 2`, `Print by section`, `Request history`. `Adviser requests: On` with `Disable requests` sits above the tabs.
2. To approve lists Juan Dela Cruz, Maria Santos, Jose Reyes, Mark Bautista. Jose Reyes shows `Decline suggested` and `Official ID already issued`, with its box disabled. Every row has Decline. No `Select …` boxes.
3. Select all → `Approve (3)`. Click it: the "Approve lost passes?" dialog appears (Maria Santos is Lost). Confirm: `3 passes approved. Their advisers were notified.` The tab reads `To approve · 1`.
4. Request history: `Approved: adviser can print` lists Ana Mendoza and the three just approved, each with the status label. `Printed` lists Paolo Aquino; `Declined` lists Maria Santos.
5. To print lists Angelica Garcia and Katrina Ramos only. Prepare passes shows the preview's error message (printing is not available here); nothing else breaks.
6. Print by section: choose Grade 7 - Rizal. Angelica Garcia shows `In To print`; Jose Reyes shows `In To approve`.
7. Switch to `Official QR ID`: tabs `Reprint requests · 3`, `New learners · 1`, `Saved batch`, `Print by section`, `Request history`; the request switch is gone.
8. Reprint requests: Ramos's box is disabled with `Decline suggested`. Select all → `Add to Saved batch (2)` → `1 added to the Saved batch.` and `Not added: Angelica Garcia — The card for this LRN was never printed.`
9. `Approved: needs action` lists Paolo Aquino with `Not in batch` and `Add to batch again`. Click it: `Paolo Aquino was added to the Saved batch again.` and the section disappears.
10. QR Request history → `Declined` shows `Card found`; no buttons in the table.
11. New learners shows `New learners whose add request was approved. They need their first card.` above Ana Mendoza.
12. Reload: the page opens on the last tab used.

Grade Level Coordinator (`?me=glc`):
13. No switch. Tabs `To approve · 1` (Mark Bautista only) and `To print · 1` (Katrina Ramos only), then `Print by section`, `Request history`. It opens on To approve even though the administrator's saved tab was a QR tab. `Adviser requests: On` shows without a button.

Logistic Operator (`?me=logistic`):
14. Tabs `To print · 2`, `Print by section`, `Request history`; opens on To print. Request history offers `Printed` and `Declined` only, starting with Printed.

Failure (`?fail=qr`, administrator):
15. `Official QR ID 1` (New learners only). `Reprint requests` has no count; opening it shows `Could not load the requests. Please try again.` with `Try again`.

Layout:
16. At 375 px wide (`resize_window` preset `mobile`), the switch and tabs wrap without overflowing; then `preset: 'desktop'` again. With `?theme=dark`, labels and counts stay readable.

Stop the preview server by its process id.

- [ ] **Step 6: Commit**

```bash
git add tests/browser/id-cards.config.mjs tests/browser/id-cards.html tests/browser/id-cards.jsx tests/browser/id-cards-fixture.js tests/browser/README.md
git -c gc.auto=0 -c maintenance.auto=false commit -m "test(sims): synthetic preview of the reorganized ID Cards page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Full check and release checklist

**Files:**
- Create: `docs/releases/2026-12-12-id-cards-tabs/README.md`

**Interfaces:** none.

- [ ] **Step 1: Run every SIMS test**

Run: `npx vitest run`
Expected: PASS, with no skipped files.

- [ ] **Step 2: Build once to catch import errors**

The build needs the Firebase settings from the main checkout's `.env`. Load them into this process only (never copy the file or print values), build, then delete the output so nobody deploys a root build:

```powershell
$main = 'C:\Users\jitsb\OneDrive - Department of Education\Desktop\APPS\bnhs-sims'
Get-Content "$main\.env" | Where-Object { $_ -match '^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*)$' } | ForEach-Object { [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim().Trim('"'), 'Process') }
npm run build
Remove-Item dist -Recurse -Force
```

Expected: `vite build` finishes without errors.

- [ ] **Step 3: Write the release checklist**

Create `docs/releases/2026-12-12-id-cards-tabs/README.md`:

```markdown
# ID Cards tab organization — release checklist

Spec: `docs/superpowers/specs/2026-12-12-id-cards-tab-organization-design.md`.
Plan: `docs/superpowers/plans/2026-12-12-id-cards-tab-organization.md`.

## What ships

SIMS hosting only (`hosting:sims`). No rules, indexes, functions, Parent App or kiosk change.

## Base tree

Never deploy a root build of `master`. Start from the live SIMS release tree recorded in
`docs/audits/deployments/2026-12-11-temp-pass-new-layout/` (the 2026-12-10 release tree plus PR 136),
and port this change onto it with the same recipe (`port-sims.mjs`, `port-report.json`), as that record
describes.

## Files to port

Added:
- `src/lib/idCardTabs.js`
- `src/pages/idCards/useRequestList.js`, `RequestParts.jsx`, `PassRequestTable.jsx`
- `src/pages/idCards/PassApproveTab.jsx`, `PassPrintTab.jsx`, `PassHistoryTab.jsx`, `QrHistoryTab.jsx`
- their tests: `src/lib/idCardTabs.test.js`, `src/pages/IDCardsPage.test.js`,
  `src/pages/idCards/{RequestParts,PassRequestTable,PassApproveTab,PassPrintTab,PassHistoryTab,QrHistoryTab}.test.js`

Changed:
- `src/pages/IDCardsPage.jsx`
- `src/pages/idCards/QrRequestsTab.jsx`, `ApprovePasses.jsx`, `PassPrintParts.jsx`, `TempPassesTab.jsx`, `RecentlyApprovedTab.jsx`
- `src/lib/idCardBatchLog.js`, `src/lib/idCardQueue.js`
- tests: `QrRequestsTab.test.js`, `ApprovePasses.test.js`, `TempPassesTab.test.js`, `RecentlyApprovedTab.test.js`,
  `src/lib/idCardBatchLog.test.js`, `src/lib/idCardQueue.test.js`

Removed:
- `src/pages/idCards/PassRequestsTab.jsx`, `src/pages/idCards/PassRequestsTab.test.js`

## Before deploying

- All SIMS tests pass in the prepared tree.
- The bundle contains the reCAPTCHA site key (grep the built JS for the `6L…` key) before publishing.

## After deploying

- Verify the live HTML and every asset against the new build, and record the result and source revision
  under `docs/audits/deployments/2026-12-12-id-cards-tabs/`.
- Sign in as an administrator: the switch shows both groups with counts; To approve, To print and
  Reprint requests list what the old Requests and QR requests tabs listed.
- Sign in as a Grade Level Coordinator: Temporary pass tabs only, opening on To approve, own grade only.
- Sign in as a Logistic Operator: To print, Print by section and Request history only.
```

- [ ] **Step 4: Commit**

```bash
git add docs/releases/2026-12-12-id-cards-tabs/README.md
git -c gc.auto=0 -c maintenance.auto=false commit -m "docs: release checklist for the ID Cards tab organization

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
