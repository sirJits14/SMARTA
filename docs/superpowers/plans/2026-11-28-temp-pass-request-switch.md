# Temporary Pass Request Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let administrators switch new adviser temporary pass requests off and on from SIMS.

**Architecture:** One field, `settings/app.passRequestsEnabled`, written directly by SIMS under the existing admin write rule. The request callable enforces it, and `getTempPassRequests` reports it so the Parent App can show a closed view.

**Tech Stack:** Firebase Functions v2 + Firestore, React 19 + Vite (SIMS root app and `parent/`), plain JS in `shared/`, Vitest (`renderToStaticMarkup`, no DOM), Firebase emulators.

Spec: `docs/superpowers/specs/2026-11-28-temp-pass-request-switch-design.md`.

## Global Constraints

- Only `passRequestsEnabled === false` means off. A missing field means on.
- Server and Parent copy, exactly: `Temporary pass requests are closed for now.`
- SIMS copy, exactly: `Adviser requests: On`, `Adviser requests: Off`, `Advisers cannot send new requests. Waiting requests can still be printed.`, buttons `Disable requests` / `Enable requests`.
- Only administrators get the button. Grade level coordinators and logistic operators see the status.
- Off stops only new adviser requests. Prepare, print, mark printed, decline, withdraw and the Temporary passes tab keep working.
- No new callable, Firestore rule or index. No kiosk change.
- No new dependencies; never run `npm install` in a worktree (`node_modules` folders are junctions).
- All Parent App copy lives in `parent/src/strings.js`. Keep the theme choice only in Settings > Appearance and the Sessions calendar button icon-only.
- Work on branch `claude/temp-pass-request-switch`. Commit with `git -c gc.auto=0 -c maintenance.auto=false commit` (OneDrive locks make Git's auto cleanup prompt forever) and end every message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Never kill processes by name.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `shared/tempPassRequests.js` | modify | The one definition of "requests are open" and the closed message |
| `functions/src/handlers/tempPassRequests.js` | modify | Refuse new requests while off; report `requestsOpen` |
| `src/data/settings.js` | modify | Write the switch |
| `src/pages/idCards/RequestSwitch.jsx` | create | Status line and administrator button |
| `src/pages/idCards/PassRequestsTab.jsx` | modify | Show the switch above the request filters |
| `parent/src/lib/passRequests.js` | modify | Carry `closed` with a loaded class list |
| `parent/src/hooks/usePassRequests.js` | modify | Use that shape |
| `parent/src/screens/school/PassRequestSheet.jsx` | modify | Closed view |
| `parent/src/strings.js` | modify | Closed message |
| `docs/releases/2026-11-28-temp-pass-request-switch/README.md` | create | Release checklist |

---

### Task 1: The server obeys the switch

**Files:**
- Modify: `shared/tempPassRequests.js` (after `export const DECLINE_REASON_MAX = 300;`)
- Test: `shared/tempPassRequests.test.js`
- Modify: `functions/src/handlers/tempPassRequests.js` (imports, `requestTempPasses`, `getTempPassRequests`)
- Test: `functions/test/emulator/tempPassRequests.test.js`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `passRequestsOpen(settings: object | undefined): boolean` and `PASS_REQUESTS_CLOSED: string` from `shared/tempPassRequests.js`; `getTempPassRequests` resolves to `{ learners, requests, requestsOpen: boolean }`.

- [ ] **Step 1: Write the failing shared test**

In `shared/tempPassRequests.test.js`, add `passRequestsOpen, PASS_REQUESTS_CLOSED` to the existing import from `./tempPassRequests.js`, then append:

```js
describe('the adviser request switch', () => {
  it('is off only when passRequestsEnabled is exactly false', () => {
    expect(passRequestsOpen({ passRequestsEnabled: false })).toBe(false);
    for (const settings of [undefined, null, {}, { passRequestsEnabled: true }, { passRequestsEnabled: 'false' }, { passRequestsEnabled: 0 }]) {
      expect(passRequestsOpen(settings), JSON.stringify(settings)).toBe(true);
    }
  });
  it('has one closed message', () => {
    expect(PASS_REQUESTS_CLOSED).toBe('Temporary pass requests are closed for now.');
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run shared/tempPassRequests.test.js`
Expected: FAIL (`passRequestsOpen is not a function`).

- [ ] **Step 3: Add the shared definition**

In `shared/tempPassRequests.js`, directly after `export const DECLINE_REASON_MAX = 300;`:

```js

// Administrators switch new adviser requests off in SIMS (settings/app.passRequestsEnabled).
// Only an explicit false is off, so a project that never set it keeps accepting requests.
export const passRequestsOpen = (settings) => settings?.passRequestsEnabled !== false;
export const PASS_REQUESTS_CLOSED = 'Temporary pass requests are closed for now.';
```

- [ ] **Step 4: Run it and see it pass**

Run: `npx vitest run shared/tempPassRequests.test.js`
Expected: PASS.

- [ ] **Step 5: Write the failing emulator tests**

In `functions/test/emulator/tempPassRequests.test.js`, insert this block directly before `describe('callable wrappers', () => {`:

```js
describe('requests switched off', () => {
  const CLOSED = 'Temporary pass requests are closed for now.';
  const refused = { code: 'failed-precondition', message: CLOSED };
  const turn = (enabled) => db().doc('settings/app').update({ passRequestsEnabled: enabled });

  it('refuses a new request, files nothing and does not use up the rate limit', async () => {
    await turn(false);
    await expect(ask([item('S1')])).rejects.toMatchObject(refused);
    expect(await all()).toEqual([]);
    expect(await audits()).toEqual([]);
    expect(await read('rate_limits/adv')).toBeUndefined();
  });
  it('accepts requests again when switched back on', async () => {
    await turn(false);
    await turn(true);
    expect((await ask([item('S1')])).created).toHaveLength(1);
  });
  it('stops the remaining learners when switched off during a call, keeping those already filed', async () => {
    const real = db();
    // Switches off right after the first learner's filing commits.
    const switching = new Proxy(real, { get(target, key) {
      if (key === 'runTransaction') {
        return async (work) => {
          const result = await target.runTransaction(work);
          if (result?.requestId) await turn(false);
          return result;
        };
      }
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    } });
    await expect(requestTempPasses({ ...school('adv'), db: switching }, { sectionId: 'SEC1', items: [item('S1'), item('S3')] }))
      .rejects.toMatchObject(refused);
    expect((await pending()).map((r) => r.studentId)).toEqual(['S1']);
  });
  it('tells the adviser whether requests are open', async () => {
    const open = async () => (await getTempPassRequests(school('adv'), { sectionId: 'SEC1' })).requestsOpen;
    expect(await open()).toBe(true);
    await turn(false);
    expect(await open()).toBe(false);
    await turn(true);
    expect(await open()).toBe(true);
  });
  it('still lets waiting requests be withdrawn, prepared, printed and declined', async () => {
    const a = await filed('S1');
    const b = await filed('S3');
    const c = await filed('S2', 'new', 'adv2');
    await turn(false);
    await expect(withdrawTempPassRequest(school('adv'), { requestId: b })).resolves.toEqual({ ok: true });
    expect((await fulfil([a])).issued).toHaveLength(1);
    await expect(markPrinted([a])).resolves.toEqual({ printed: 1 });
    await expect(decline(c)).resolves.toEqual({ ok: true });
    expect((await list()).requests).toEqual([]);
    expect((await issueDirect(['S3'])).issued).toHaveLength(1);
  });
});

```

The last test needs `S2` to be requestable by `adv2`. The file's `beforeEach` already puts `S2` in `SEC2` (see the comment "S2 (seeded unenrolled) joins SEC2"); confirm that before running.

- [ ] **Step 6: Run them and see them fail**

Run:

```bash
node scripts/syncShared.mjs
firebase emulators:exec --only firestore,auth --project demo-bnhs "cd functions && npx vitest run test/emulator/tempPassRequests.test.js"
```

Expected: the five new tests FAIL (requests are accepted while off; `requestsOpen` is `undefined`) except "accepts requests again"; every older test passes.

- [ ] **Step 7: Enforce the switch**

In `functions/src/handlers/tempPassRequests.js`:

(a) Extend the shared import:

```js
import {
  DECLINE_REASON_MAX, MAX_PENDING_PASS_REQUESTS, PASS_NOTE_MAX, PASS_REQUESTS_CLOSED, PASS_REQUEST_REASONS, canPrintGrade, cleanPassText,
  declinedNotice, isActivePassFor, passRequestBlocker, passRequestsOpen, readyNotice, reasonError,
} from '../../shared/tempPassRequests.js';
```

(b) Add after the `currentSection` function:

```js
// Administrators can switch new requests off. Inside a filing transaction the read makes a switch
// made during the call take effect on the next learner.
async function requireRequestsOpen(db, tx) {
  const ref = db.doc('settings/app');
  const snap = tx ? await tx.get(ref) : await ref.get();
  if (!passRequestsOpen(snap.data())) fail('failed-precondition', PASS_REQUESTS_CLOSED);
}
```

(c) In `requestTempPasses`, add the first check on the line before `await enforceRateLimit(db, uid, 'tempPassRequest', ...)`:

```js
  // Before the rate limit, so refused attempts do not use up the adviser's hourly budget.
  await requireRequestsOpen(db);
```

(d) Inside the filing transaction, directly after `const now = await loadSchoolActor(deps, tx);`:

```js
      await requireRequestsOpen(db, tx);
```

(e) In `getTempPassRequests`, read the settings with the first two queries and return the flag. The first `Promise.all` becomes:

```js
  const [enrolled, mine, settings] = await Promise.all([
    db.collection('enrollments').where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).where('status', '==', 'enrolled').get(),
    requestsOf(db).where('requestedByUid', '==', uid).where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).get(),
    db.doc('settings/app').get(),
  ]);
```

and its final `return { learners, requests };` becomes:

```js
  return { learners, requests, requestsOpen: passRequestsOpen(settings.data()) };
```

- [ ] **Step 8: Run the tests and see them pass**

Run:

```bash
node scripts/syncShared.mjs
firebase emulators:exec --only firestore,auth --project demo-bnhs "cd functions && npx vitest run test/emulator/tempPassRequests.test.js"
```

Expected: PASS, 50 tests (45 existing + 5).

- [ ] **Step 9: Commit**

```bash
git add shared/tempPassRequests.js shared/tempPassRequests.test.js functions/src/handlers/tempPassRequests.js functions/test/emulator/tempPassRequests.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(functions): refuse adviser pass requests while switched off

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

(`functions/shared/` is generated by `syncShared.mjs` and ignored; do not add it.)

---

### Task 2: The switch in SIMS

**Files:**
- Modify: `src/data/settings.js`
- Test: `src/data/settings.test.js`
- Create: `src/pages/idCards/RequestSwitch.jsx`
- Test: `src/pages/idCards/RequestSwitch.test.js`
- Modify: `src/pages/idCards/PassRequestsTab.jsx`
- Test: `src/pages/idCards/PassRequestsTab.test.js`

**Interfaces:**
- Consumes: `passRequestsOpen(settings)` from `shared/tempPassRequests.js` (Task 1).
- Produces: `setPassRequestsEnabled(enabled: boolean): Promise<void>`; default export `RequestSwitch({ me, settings, loading, error })`; `saveSwitch(open: boolean, { setBusy, setFailed }): Promise<void>`.

- [ ] **Step 1: Write the failing data test**

In `src/data/settings.test.js`, change the import to `import { updateSettings, setPassRequestsEnabled } from './settings.js';` and add inside `describe('school settings', ...)`:

```js
  it('switches adviser pass requests without touching other settings', async () => {
    await setPassRequestsEnabled(false);
    await setPassRequestsEnabled(true);
    expect(writes).toEqual([
      ['settings/app', { passRequestsEnabled: false }, { merge: true }],
      ['settings/app', { passRequestsEnabled: true }, { merge: true }],
    ]);
  });
```

- [ ] **Step 2: Write the failing component test**

Create `src/pages/idCards/RequestSwitch.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const writes = vi.hoisted(() => ({ calls: [], fail: false }));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/settings.js', () => ({
  setPassRequestsEnabled: async (value) => { writes.calls.push(value); if (writes.fail) throw new Error('denied'); },
}));

import RequestSwitch, { saveSwitch } from './RequestSwitch.jsx';

const h = React.createElement;
const admin = { role: 'admin' };
const others = [{ role: 'logistic' }, { role: 'glc', gradeLevel: 8 }];
const off = { passRequestsEnabled: false };
const render = (me, settings, over = {}) => renderToStaticMarkup(h(RequestSwitch, { me, settings, loading: false, error: null, ...over }));

beforeEach(() => { writes.calls = []; writes.fail = false; });

describe('adviser request switch', () => {
  it.each([admin, ...others])('shows %o that requests are on unless switched off', (me) => {
    for (const settings of [null, {}, { passRequestsEnabled: true }]) {
      const html = render(me, settings);
      expect(html).toContain('>Adviser requests: On<');
      expect(html).not.toContain('Advisers cannot send new requests.');
    }
    const html = render(me, off);
    expect(html).toContain('>Adviser requests: Off<');
    expect(html).toContain('Advisers cannot send new requests. Waiting requests can still be printed.');
  });
  it('gives an administrator the button that changes the state', () => {
    expect(render(admin, {})).toContain('>Disable requests</button>');
    expect(render(admin, off)).toContain('>Enable requests</button>');
  });
  it.each(others)('gives %o no button', (me) => {
    expect(render(me, {})).not.toContain('<button');
    expect(render(me, off)).not.toContain('<button');
  });
  it('shows nothing until the settings are known', () => {
    expect(render(admin, null, { loading: true })).toBe('');
    expect(render(admin, null, { error: new Error('x') })).toBe('');
  });
});

describe('saveSwitch', () => {
  const states = () => { const log = []; return { log, setBusy: (v) => log.push(['busy', v]), setFailed: (v) => log.push(['failed', v]) }; };
  it('writes the opposite of the current state', async () => {
    await saveSwitch(true, states());
    await saveSwitch(false, states());
    expect(writes.calls).toEqual([false, true]);
  });
  it('holds the button while saving', async () => {
    const s = states();
    await saveSwitch(true, s);
    expect(s.log).toEqual([['busy', true], ['failed', false], ['busy', false]]);
  });
  it('reports a failed save and releases the button', async () => {
    writes.fail = true;
    const s = states();
    await saveSwitch(true, s);
    expect(s.log).toEqual([['busy', true], ['failed', false], ['failed', true], ['busy', false]]);
  });
});
```

- [ ] **Step 3: Write the failing tab test**

In `src/pages/idCards/PassRequestsTab.test.js`, add inside `describe('pass requests tab', ...)`:

```js
  it('shows the adviser request switch above the filters, with the button for administrators only', () => {
    fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV', passRequestsEnabled: false };
    const html = render({ role: 'admin' });
    expect(html).toContain('>Adviser requests: Off<');
    expect(html).toContain('>Enable requests</button>');
    expect(html.indexOf('Adviser requests: Off')).toBeLessThan(html.indexOf('aria-label="Show requests"'));
    // The waiting list stays usable while requests are off.
    expect(row(html, 'ABAD, ANA')).toContain('>Decline<');
    const logistic = render({ role: 'logistic' });
    expect(logistic).toContain('>Adviser requests: Off<');
    expect(logistic).not.toContain('Enable requests');
  });
```

- [ ] **Step 4: Run them and see them fail**

Run: `npx vitest run src/data/settings.test.js src/pages/idCards/RequestSwitch.test.js src/pages/idCards/PassRequestsTab.test.js`
Expected: FAIL (`setPassRequestsEnabled` is not a function; `RequestSwitch.jsx` not found; no switch in the tab).

- [ ] **Step 5: Add the write**

Append to `src/data/settings.js`:

```js

// Whether class advisers can send new temporary pass requests. Administrators change it on the
// Requests tab; only this field is written.
export const setPassRequestsEnabled = (enabled) => setDoc(doc(db, 'settings', 'app'), { passRequestsEnabled: enabled === true }, { merge: true });
```

- [ ] **Step 6: Create the component**

Create `src/pages/idCards/RequestSwitch.jsx`:

```jsx
import { useState } from 'react';
import { Btn } from '../../components/ui.jsx';
import { setPassRequestsEnabled } from '../../data/settings.js';
import { passRequestsOpen } from '../../../shared/tempPassRequests.js';
import { isAdmin } from '../../lib/access.js';
import { T } from '../../styles.js';

export async function saveSwitch(open, { setBusy, setFailed }) {
  setBusy(true);
  setFailed(false);
  try { await setPassRequestsEnabled(!open); }
  catch { setFailed(true); }
  finally { setBusy(false); }
}

// Whether class advisers can send new requests. Everyone on the Requests tab sees the state;
// administrators change it. Waiting requests can be handled either way.
export default function RequestSwitch({ me, settings, loading, error }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (loading || error) return null;
  const open = passRequestsOpen(settings);
  return (
    <section aria-label="Adviser pass requests" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingBottom: 12, marginBottom: 12, borderBottom: `1px solid ${T.border}` }}>
      <div>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{`Adviser requests: ${open ? 'On' : 'Off'}`}</p>
        {!open && <p style={{ margin: '4px 0 0', fontSize: 13, color: T.inkMuted }}>Advisers cannot send new requests. Waiting requests can still be printed.</p>}
        {failed && <p role="alert" className="sims-feedback">Could not save the change. Please try again.</p>}
      </div>
      {isAdmin(me) && (
        <Btn variant={open ? 'ghost-danger' : 'solid'} disabled={busy} onClick={() => saveSwitch(open, { setBusy, setFailed })}>
          {open ? 'Disable requests' : 'Enable requests'}
        </Btn>
      )}
    </section>
  );
}
```

- [ ] **Step 7: Show it on the Requests tab**

In `src/pages/idCards/PassRequestsTab.jsx`, add the import beside the other local imports:

```js
import RequestSwitch from './RequestSwitch.jsx';
```

and insert as the first child of the filters card, directly after `<Card style={{ padding: 20, marginBottom: 16 }}>` that precedes `<PrintMessages ...>`:

```jsx
          <RequestSwitch me={me} settings={settingsResource.data} loading={settingsResource.loading} error={settingsResource.error} />
```

- [ ] **Step 8: Run the tests and see them pass**

Run: `npm test`
Expected: PASS, all SIMS and shared tests.

- [ ] **Step 9: Commit**

```bash
git add src/data/settings.js src/data/settings.test.js src/pages/idCards/RequestSwitch.jsx src/pages/idCards/RequestSwitch.test.js src/pages/idCards/PassRequestsTab.jsx src/pages/idCards/PassRequestsTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): administrators switch adviser pass requests on and off

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Parent App closed view

**Files:**
- Modify: `parent/src/strings.js` (after `passRequestRetry`)
- Modify: `parent/src/lib/passRequests.js` (`passListFor`)
- Test: `parent/src/lib/passRequests.test.js`
- Modify: `parent/src/hooks/usePassRequests.js`
- Modify: `parent/src/screens/school/PassRequestSheet.jsx`
- Test: `parent/src/screens/school/PassRequestSheet.test.js`

**Interfaces:**
- Consumes: `getTempPassRequestsFn` returns `requestsOpen: boolean` (Task 1; missing from the older function); `PASS_REQUESTS_CLOSED` from `shared/tempPassRequests.js`.
- Produces: `loadedList(sectionId, data)` and `passListFor(...)` both carry `closed: boolean`; exports `PassRequestChoosing({ closed, ...listProps })` and `answerErrorFor({ listShown, closed, error }): string`.

- [ ] **Step 1: Write the failing list-state tests**

In `parent/src/lib/passRequests.test.js`, add `loadedList` to the import from `./passRequests.js`, and replace the whole `describe('passListFor', ...)` block with:

```js
describe('passListFor', () => {
  const state = { sectionId: 'sec-1', learners: [learner('A')], requests: [], closed: false, loading: false, error: '' };
  it('hands out the list only for the class it was loaded for', () => {
    expect(passListFor(state, 'sec-1', true)).toEqual({ learners: state.learners, requests: [], closed: false, loading: false, error: '' });
    expect(passListFor(state, 'sec-2', true)).toEqual({ learners: null, requests: null, closed: false, loading: true, error: '' });
  });
  it('hands out nothing while disabled', () => {
    expect(passListFor({ ...state, closed: true }, 'sec-1', false)).toEqual({ learners: null, requests: null, closed: false, loading: false, error: '' });
  });
  it('keeps the closed state with its class', () => {
    expect(passListFor({ ...state, closed: true }, 'sec-1', true).closed).toBe(true);
    expect(passListFor({ ...state, closed: true }, 'sec-2', true).closed).toBe(false);
  });
});

describe('loadedList', () => {
  const data = { learners: [learner('A')], requests: [] };
  it('is closed only when the server says requests are not open', () => {
    expect(loadedList('sec-1', { ...data, requestsOpen: false })).toEqual({ sectionId: 'sec-1', ...data, closed: true, loading: false, error: '' });
    expect(loadedList('sec-1', { ...data, requestsOpen: true }).closed).toBe(false);
    // An older server does not send the field.
    expect(loadedList('sec-1', data).closed).toBe(false);
  });
});
```

- [ ] **Step 2: Write the failing screen tests**

In `parent/src/screens/school/PassRequestSheet.test.js`, change the component import to:

```js
import { PassRequestAnswer, PassRequestChoosing, PassRequestList, PassRequestHistory, answerErrorFor } from './PassRequestSheet.jsx';
import { PASS_REQUESTS_CLOSED } from '../../../../shared/tempPassRequests.js';
```

and append:

```js
describe('requests switched off', () => {
  const choosing = (props) => renderToStaticMarkup(createElement(PassRequestChoosing, {
    learners, picks: { S1: '' }, note: '', busy: false, loading: false, error: '', onToggle() {}, onChoose() {}, onNote() {}, onSend() {}, onClose() {}, ...props,
  }));
  it('uses the same words as the server', () => {
    expect(S.passRequestClosed).toBe(PASS_REQUESTS_CLOSED);
  });
  it('shows the closed message in place of the learners, the note and Send', () => {
    const html = choosing({ closed: true });
    expect(html).toContain(S.passRequestClosed);
    expect(html).toContain('role="status"');
    for (const gone of ['<input', '<textarea', '<button', 'ABAD, BEN']) expect(html).not.toContain(gone);
  });
  it('shows the class list when requests are open', () => {
    const html = choosing({ closed: false });
    expect(html).toContain('ABAD, BEN');
    expect(html).toContain(S.passRequestSend);
    expect(html).not.toContain(S.passRequestClosed);
  });
  it('does not repeat the closed refusal above the closed message, but shows any other failure', () => {
    expect(answerErrorFor({ listShown: false, closed: true, error: S.passRequestClosed })).toBe('');
    expect(answerErrorFor({ listShown: false, closed: true, error: 'No connection.' })).toBe('No connection.');
    expect(answerErrorFor({ listShown: false, closed: false, error: 'No connection.' })).toBe('No connection.');
    // With the list on screen the error sits beside Send instead.
    expect(answerErrorFor({ listShown: true, closed: false, error: 'No connection.' })).toBe('');
  });
});
```

- [ ] **Step 3: Run them and see them fail**

Run: `npm --prefix parent test -- src/lib/passRequests.test.js src/screens/school/PassRequestSheet.test.js`
Expected: FAIL (`loadedList` and `PassRequestChoosing` are not exported; `closed` is missing).

- [ ] **Step 4: Add the string**

In `parent/src/strings.js`, directly after the `passRequestRetry` line:

```js
  passRequestClosed: 'Temporary pass requests are closed for now.',
```

- [ ] **Step 5: Carry the state**

In `parent/src/lib/passRequests.js`, replace `passListFor` (keep its comment above it) with:

```js
export function passListFor(state, sectionId, active) {
  if (!active || state.sectionId !== sectionId) return { learners: null, requests: null, closed: false, loading: active, error: '' };
  const { learners, requests, closed, loading, error } = state;
  return { learners, requests, closed: closed === true, loading, error };
}

// The state for a class list that just arrived. Only an explicit "not open" closes requests.
export const loadedList = (sectionId, data) => ({ sectionId, learners: data.learners, requests: data.requests,
  closed: data.requestsOpen === false, loading: false, error: '' });
```

In `parent/src/hooks/usePassRequests.js`:

- import: `import { loadedList, passListFor } from '../lib/passRequests.js';`
- initial state: `useState({ sectionId: '', learners: null, requests: null, closed: false, loading: false, error: '' })`
- success line: `if (request === sequence.current) setState(loadedList(sectionId, data));`
- in the comment above the hook, add the sentence: `` `closed` is true while requests are switched off. ``

- [ ] **Step 6: Show the closed view**

In `parent/src/screens/school/PassRequestSheet.jsx`:

(a) Add after the `PassRequestList` function:

```jsx
// The choosing view: the class list, or the notice that requests are switched off.
export function PassRequestChoosing({ closed, ...list }) {
  if (closed) return <p className="class-note" role="status">{S.passRequestClosed}</p>;
  return <PassRequestList {...list} />;
}

// A failed send shows beside the Send button. Without that foot it joins the answer at the top,
// except the "closed" refusal, which the closed view already says.
export function answerErrorFor({ listShown, closed, error }) {
  if (listShown) return '';
  return closed && error === S.passRequestClosed ? '' : error;
}
```

(b) In `PassRequestSheet`, take `closed` from the hook:

```js
  const { learners, requests, closed, loading, error: loadError, refresh } = usePassRequests(sectionId);
```

(c) Replace these two lines

```js
  // A failed send shows beside the Send button. Without that foot (Sent requests, or no list) it joins the answer.
  const answerError = choosing && learners ? '' : error;
```

with

```js
  const listShown = choosing && Boolean(learners) && !closed;
  const answerError = answerErrorFor({ listShown, closed: choosing && closed, error });
```

(d) The sheet hint becomes:

```jsx
    <Sheet title={S.passRequestTitle} hint={choosing && !closed ? `${classLabel} · ${S.passRequestHint}` : classLabel} busy={busy} onClose={onClose}>
```

(e) Replace the `<PassRequestList ... />` element inside `{choosing && learners && ( ... )}` with:

```jsx
        <PassRequestChoosing closed={closed} learners={learners} picks={picks} note={note} busy={busy} loading={loading} error={error}
          onToggle={toggle} onChoose={choose} onNote={setNote} onSend={send} onClose={onClose} />
```

(f) The bottom Close button's condition `{!(choosing && learners) && ...}` becomes `{!listShown && ...}`.

- [ ] **Step 7: Run the Parent tests and see them pass**

Run: `npm --prefix parent test`
Expected: PASS, all Parent tests (including the strings rules).

- [ ] **Step 8: Commit**

```bash
git add parent/src/strings.js parent/src/lib/passRequests.js parent/src/lib/passRequests.test.js parent/src/hooks/usePassRequests.js parent/src/screens/school/PassRequestSheet.jsx parent/src/screens/school/PassRequestSheet.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(parent): say when temporary pass requests are closed

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Release checklist and full verification

**Files:**
- Create: `docs/releases/2026-11-28-temp-pass-request-switch/README.md`

**Interfaces:**
- Consumes: the finished Tasks 1–3.
- Produces: the checklist the release follows.

- [ ] **Step 1: Write the checklist**

Create `docs/releases/2026-11-28-temp-pass-request-switch/README.md`:

```markdown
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
```

- [ ] **Step 2: Run every suite**

Run each and read the summary:

```bash
npm test
npm --prefix parent test
npm --prefix functions test
firebase emulators:exec --only firestore,auth --project demo-bnhs "cd functions && npx vitest run test/emulator --no-file-parallelism"
```

Expected: all PASS. The rules are unchanged, so the rules suite is not part of this check.

- [ ] **Step 3: Check the layout in the emulators (optional if the harness is already set up)**

Follow the project's emulator browser check (memory note `emulator-browser-check`): open ID Cards → Requests as an administrator, toggle the switch, and open the Parent request screen in both states at 375 px. Record in the task report whether this was done; do not claim it if it was not.

- [ ] **Step 4: Commit**

```bash
git add docs/releases/2026-11-28-temp-pass-request-switch/README.md
git -c gc.auto=0 -c maintenance.auto=false commit -m "docs: release checklist for the pass request switch

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```
