# Adviser-made activation slip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A class adviser opens a learner from the Parent App Class tab, taps **New activation slip**, gives a reason, and gets a new slip (save as image or print) — no approval; the learner's previous slip stops working at once.

**Architecture:** One new school callable, `reissueClassActivationCodeFn`, reuses the existing `issueCodeFor` from `functions/src/handlers/codes.js` (revoke open codes, issue a code with slots pre-filled from active links). The slip text moves to `shared/activationSlip.js` so SIMS and the Parent App print the same words and QR link. The Parent App draws the slip on a canvas (QR via a lazily loaded `qrcode`), then saves it with the existing share/download helper or prints it.

**Tech Stack:** Firebase Functions v2 (Node 22, firebase-admin), Firestore emulator + Vitest, React 19 + Vite (Parent App), `qrcode` 1.5.

**Spec:** [docs/superpowers/specs/2026-12-04-qr-reprint-and-adviser-slip-design.md](../specs/2026-12-04-qr-reprint-and-adviser-slip-design.md) — Part 2.

## Global Constraints

- No approval step: the slip is usable immediately; only an audit row records it.
- Only the adviser of the learner's current-school-year section (`isSectionAdviser`), year not ended, learner not `activationRestricted`.
- Linked guardians stay linked; slot counting is `issueCodeFor`'s (never change it).
- Reason required: Lost, Damaged, Not received, Other (Other needs text); stored text ≤ 200 characters.
- Raw code returned once, never stored (only `hashCode(code)` is a document id, as today).
- Audit: `code.reissued`, `actorType: 'adviser'`, `actorUid` = adviser email.
- SIMS slip output must not change (`src/lib/slipLayout.test.js` and `src/components/printedNames.test.js` keep passing).
- Parent initial bundle stays under 260 KB gzipped: `qrcode` is only imported dynamically.
- Worktree setup (once, before Task 1): junction `node_modules`, `functions/node_modules`, `parent/node_modules` to the main checkout (see memory `worktree-node-modules-junctions`). Never `npm install` inside the worktree.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

| File | Responsibility |
|---|---|
| `shared/activationSlip.js` (new) | Slip URL, printed code format, instructions text, reason choices → reason text |
| `shared/activationSlip.test.js` (new) | Unit tests for the above |
| `src/lib/slipLayout.js` (modify) | Re-export the three moved helpers; layout code unchanged |
| `functions/src/handlers/codes.js` (modify) | `export` on `issueCodeFor` only |
| `functions/src/handlers/adviserSlips.js` (new) | `reissueClassActivationCode` handler |
| `functions/src/callable.js` (modify) | `LIMITS.adviserReissueCode` |
| `functions/index.js` (modify) | `reissueClassActivationCodeFn = schoolCall(...)` |
| `functions/test/emulator/adviserSlips.test.js` (new) | Emulator tests |
| `parent/package.json`, `parent/package-lock.json` (modify) | add `qrcode` |
| `parent/src/lib/slipImage.js` (new) | Slip content, text wrapping, canvas drawing, PNG file |
| `parent/src/lib/slipImage.test.js` (new) | Unit tests |
| `parent/src/screens/school/NewSlipSheet.jsx` (new) | Reason form → call → slip result with Save image / Print |
| `parent/src/screens/school/NewSlipSheet.test.js` (new) | Render tests |
| `parent/src/screens/school/LearnerHistory.jsx` (modify) | "New activation slip" link + sheet |
| `parent/src/screens/school/ClassTab.css` (modify) | Slip preview and print-only styles |
| `parent/src/strings.js` (modify) | New strings |

---

### Task 1: Shared slip text

**Files:**
- Create: `shared/activationSlip.js`, `shared/activationSlip.test.js`
- Modify: `src/lib/slipLayout.js:31-37`

**Interfaces:**
- Produces: `activationUrl(base, code) → string`, `formatCodeForPrint(code) → 'ABCD-EFGH'`, `slipInstructions(portalUrl, schoolYear) → string`, `SLIP_REASONS: [value, label][]`, `SLIP_REASON_MAX = 200`, `slipReasonText(choice, other) → string` ('' when incomplete).

- [ ] **Step 1: Write the failing test** — `shared/activationSlip.test.js`

```js
import { describe, expect, it } from 'vitest';
import { activationUrl, formatCodeForPrint, slipInstructions, SLIP_REASONS, SLIP_REASON_MAX, slipReasonText } from './activationSlip.js';

describe('activation slip text', () => {
  it('builds the activation link without a doubled slash', () => {
    expect(activationUrl('https://bnhs-parent.web.app/', 'K7M4P2XQ')).toBe('https://bnhs-parent.web.app/activate?c=K7M4P2XQ');
  });
  it('prints the code in two groups of four', () => {
    expect(formatCodeForPrint('K7M4P2XQ')).toBe('K7M4-P2XQ');
  });
  it('names the portal host and school year', () => {
    const text = slipInstructions('https://bnhs-parent.web.app/', '2026-2027');
    expect(text).toContain('bnhs-parent.web.app.');
    expect(text).toContain('Valid SY 2026-2027');
  });
});

describe('slipReasonText', () => {
  it('offers Lost, Damaged, Not received and Other', () => {
    expect(SLIP_REASONS.map(([value]) => value)).toEqual(['lost', 'damaged', 'not-received', 'other']);
  });
  it('turns a fixed choice into its label', () => {
    expect(slipReasonText('lost')).toBe('Lost');
    expect(slipReasonText('not-received', 'ignored')).toBe('Not received');
  });
  it('needs text for Other and keeps it within the limit', () => {
    expect(slipReasonText('other', '   ')).toBe('');
    expect(slipReasonText('other', '  Torn  in half ')).toBe('Other: Torn in half');
    expect(slipReasonText('other', 'x'.repeat(400))).toHaveLength(SLIP_REASON_MAX);
  });
  it('is empty for no choice or an unknown one', () => {
    expect(slipReasonText('')).toBe('');
    expect(slipReasonText('stolen')).toBe('');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run shared/activationSlip.test.js`
Expected: FAIL — cannot find module `./activationSlip.js`.

- [ ] **Step 3: Write the implementation** — `shared/activationSlip.js`

```js
// Activation slip text shared by SIMS (sheets of slips) and the Parent App (the one slip an adviser
// makes, spec 2026-12-04). Both must print the same link and words.
export const activationUrl = (base, code) => `${base.replace(/\/+$/, '')}/activate?c=${code}`;
export const formatCodeForPrint = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

// The adviser's separate slot is deliberately not mentioned here; parents
// are told about it in the parent app's consent notice.
export const slipInstructions = (portalUrl, schoolYear) =>
  `Scan the QR or enter this code at ${portalUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}. Valid SY ${schoolYear} · up to 2 parents/guardians. Keep this private. Activating means you agree to the school's privacy notice.`;

// Why an adviser makes a new slip. The chosen label (or "Other: <text>") is the reason stored on the
// revoked code and in the audit row.
export const SLIP_REASONS = [['lost', 'Lost'], ['damaged', 'Damaged'], ['not-received', 'Not received'], ['other', 'Other']];
export const SLIP_REASON_MAX = 200;

export function slipReasonText(choice, other = '') {
  if (choice === 'other') {
    const text = String(other ?? '').replace(/\s+/g, ' ').trim();
    return text ? `Other: ${text}`.slice(0, SLIP_REASON_MAX) : '';
  }
  return SLIP_REASONS.find(([value]) => value === choice)?.[1] ?? '';
}
```

- [ ] **Step 4: Point SIMS at the shared helpers** — in `src/lib/slipLayout.js` replace the three definitions (`activationUrl`, `formatCodeForPrint`, the comment and `slipInstructions`) with:

```js
// Shared with the Parent App, which prints one slip at a time (spec 2026-12-04).
export { activationUrl, formatCodeForPrint, slipInstructions } from '../../shared/activationSlip.js';
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run shared/activationSlip.test.js src/lib/slipLayout.test.js src/components/printedNames.test.js`
Expected: PASS (all three files).

- [ ] **Step 6: Commit**

```bash
git add shared/activationSlip.js shared/activationSlip.test.js src/lib/slipLayout.js
git commit -m "Share activation slip text between SIMS and the Parent App"
```

---

### Task 2: `reissueClassActivationCodeFn`

**Files:**
- Modify: `functions/src/handlers/codes.js:35` (add `export`), `functions/src/callable.js` (LIMITS), `functions/index.js` (import + export)
- Create: `functions/src/handlers/adviserSlips.js`, `functions/test/emulator/adviserSlips.test.js`

**Interfaces:**
- Consumes: `issueCodeFor(db, { studentId, student, section, schoolYear, by, reason }) → { slip, slotsFree } | { skipped: 'fully-linked' }`; `loadSchoolActor(deps)`; `isSectionAdviser(actor, sectionId)`; `SLIP_REASON_MAX`.
- Produces: callable `reissueClassActivationCodeFn({ studentId, reason })` → `{ slip: { studentId, name, lrn, sectionLabel, schoolYear, code }, slotsFree: { guardian, adviser } }`.

- [ ] **Step 1: Write the failing emulator test** — `functions/test/emulator/adviserSlips.test.js`

```js
import { beforeEach, describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { db, clearAll, seedSchool } from './helpers.js';
import { reissueClassActivationCode } from '../../src/handlers/adviserSlips.js';
import { reissueClassActivationCodeFn } from '../../index.js';
import { hashCode } from '../../src/lib/activationCode.js';

const year = '2026-2027';
const NOW = new Date('2026-12-04T08:00:00+08:00');
const school = (uid = 'adv', email = `${uid}@deped.gov.ph`) => ({ db: db(), now: () => NOW, uid, email, displayName: 'Ava Adviser', authTime: Math.floor(NOW.getTime() / 1000) });
const make = (studentId = 'S1', reason = 'Lost', uid = 'adv') => reissueClassActivationCode(school(uid), { studentId, reason });
const codeDoc = async (code) => (await db().doc(`activation_codes/${hashCode(code)}`).get()).data();

beforeEach(async () => {
  await clearAll(); await seedSchool();
  const d = db();
  // gA stays linked to S1 as a guardian; gB's seeded link is removed so one guardian slot is free.
  await d.doc('guardian_links/gB_S1').delete();
  await d.doc('sections/SEC2').set({ name: 'Mabini', gradeLevel: 7, schoolYear: year });
  await d.doc(`enrollments/S2_${year}`).set({ studentId: 'S2', sectionId: 'SEC2', schoolYear: year, status: 'enrolled' });
  await d.doc('school_accounts/adv').set({ displayName: 'Ava Adviser', assignments: [{ role: 'adviser', schoolYear: year, sectionId: 'SEC1', gradeLevel: 7 }] });
});

describe('reissueClassActivationCode', () => {
  it('is wired as a callable', () => {
    expect(typeof reissueClassActivationCodeFn).toBe('function');
  });
  it('makes a slip for a learner in the adviser\'s class at once, with no approval', async () => {
    const r = await make();
    expect(r.slip).toMatchObject({ studentId: 'S1', name: 'Cruz, Ana B.', lrn: '100000000001', sectionLabel: 'Grade 7 – Rizal', schoolYear: year });
    expect(r.slip.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(r.slotsFree).toEqual({ guardian: 1, adviser: 1 });
    expect((await codeDoc(r.slip.code)).status).toBe('issued');
  });
  it('stops the previous slip and keeps linked guardians linked', async () => {
    const first = await make();
    const second = await make('S1', 'Other: Torn');
    expect(await codeDoc(first.slip.code)).toMatchObject({ status: 'revoked', revokedReason: 'Other: Torn', revokedBy: 'adv@deped.gov.ph' });
    expect((await codeDoc(second.slip.code)).status).toBe('issued');
    expect((await db().doc('guardian_links/gA_S1').get()).data().status).toBe('active');
  });
  it('writes an adviser audit row', async () => {
    await make('S1', 'Damaged');
    const rows = (await db().collection('audit_log').where('action', '==', 'code.reissued').get()).docs.map((d) => d.data());
    expect(rows).toEqual([{ action: 'code.reissued', actorType: 'adviser', actorUid: 'adv@deped.gov.ph', targetType: 'student', targetId: 'S1',
      details: { schoolYear: year, reason: 'Damaged', sectionId: 'SEC1', guardianSlotsFree: 1, adviserSlotsFree: 1 }, at: expect.any(Timestamp) }]);
  });
  it('refuses a learner in another class', async () => {
    await expect(make('S2')).rejects.toMatchObject({ code: 'permission-denied' });
  });
  it('refuses a restricted learner', async () => {
    await db().doc('students/S1').update({ activationRestricted: true });
    await expect(make()).rejects.toMatchObject({ code: 'failed-precondition', message: 'This learner is restricted. Ask the registrar.' });
  });
  it('refuses when every slot is linked', async () => {
    await db().doc('guardian_links/gB_S1').set({ guardianUid: 'gB', studentId: 'S1', status: 'active', schoolYear: year, relationship: 'Father', slot: 'guardian' });
    await db().doc('guardian_links/tAdv_S1').set({ guardianUid: 'tAdv', studentId: 'S1', status: 'active', schoolYear: year, relationship: 'Adviser', slot: 'adviser' });
    await expect(make()).rejects.toMatchObject({ code: 'failed-precondition', message: 'All guardian and adviser slots are linked. Ask the registrar to revoke a link first.' });
  });
  it('refuses once the school year has ended', async () => {
    await db().doc(`school_years/${year}`).set({ endedAt: Timestamp.fromDate(NOW) });
    await expect(make()).rejects.toMatchObject({ code: 'failed-precondition' });
  });
  it('needs a reason', async () => {
    await expect(make('S1', '')).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(make('S1', 'x'.repeat(201))).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run test/emulator/adviserSlips.test.js"`
Expected: FAIL — cannot find `../../src/handlers/adviserSlips.js`.

- [ ] **Step 3: Export `issueCodeFor`** — in `functions/src/handlers/codes.js` change `async function issueCodeFor(` to `export async function issueCodeFor(`. Nothing else in that file changes.

- [ ] **Step 4: Add the rate limit** — in `functions/src/callable.js`, in `LIMITS`, after `reissueCode`:

```js
  // Advisers making new parent slips in the Parent App (spec 2026-12-04): a whole class in a day.
  adviserReissueCode: { windowMs: 24 * 60 * 60 * 1000, max: 60 },
```

- [ ] **Step 5: Write the handler** — `functions/src/handlers/adviserSlips.js`

```js
// A class adviser makes a new parent activation slip for one learner in the Parent App (spec
// 2026-12-04 Part 2). No approval: the slip works at once and the learner's previous slip stops.
// Linked guardians stay linked; issueCodeFor counts them into the new code's slots.
import { CallableError } from '../errors.js';
import { enforceRateLimit, LIMITS } from '../callable.js';
import { audit } from '../audit.js';
import { logEvent } from '../log.js';
import { str } from '../lib/validators.js';
import { loadSchoolActor } from './schoolAccess.js';
import { issueCodeFor } from './codes.js';
import { isSectionAdviser } from '../../shared/learnerRequests.js';
import { SLIP_REASON_MAX } from '../../shared/activationSlip.js';

const fail = (code, message) => { throw new CallableError(code, message); };
const identifier = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const clock = (deps) => (deps.now || (() => new Date()))();
const FULL = 'All guardian and adviser slots are linked. Ask the registrar to revoke a link first.';

export async function reissueClassActivationCode(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.studentId)) fail('invalid-argument', 'Choose a learner.');
  const reason = str(input.reason, { name: 'Reason', min: 1, max: SLIP_REASON_MAX });
  const { studentId } = input;
  const actor = await loadSchoolActor(deps);
  if (actor.ended) fail('failed-precondition', 'This school year has ended.');
  const { schoolYear } = actor;
  const enrollment = (await db.doc(`enrollments/${studentId}_${schoolYear}`).get()).data();
  if (enrollment?.status !== 'enrolled' || !isSectionAdviser(actor, enrollment.sectionId)) {
    fail('permission-denied', "Only this learner's class adviser can make a new activation slip.");
  }
  await enforceRateLimit(db, uid, 'adviserReissueCode', LIMITS.adviserReissueCode, clock(deps).getTime());
  const [studentSnap, sectionSnap] = await Promise.all([db.doc(`students/${studentId}`).get(), db.doc(`sections/${enrollment.sectionId}`).get()]);
  const student = studentSnap.data();
  if (!student) fail('not-found', 'Learner not found.');
  if (student.activationRestricted === true) fail('failed-precondition', 'This learner is restricted. Ask the registrar.');
  const section = sectionSnap.data();
  if (!section || section.schoolYear !== schoolYear) fail('failed-precondition', 'This section is unavailable for the current school year.');

  const r = await issueCodeFor(db, { studentId, student, section, schoolYear, by: actor.email, reason });
  if (r.skipped) fail('failed-precondition', FULL);
  await audit(db, { action: 'code.reissued', actorType: 'adviser', actorUid: actor.email, targetType: 'student', targetId: studentId,
    details: { schoolYear, reason, sectionId: enrollment.sectionId, guardianSlotsFree: r.slotsFree.guardian, adviserSlotsFree: r.slotsFree.adviser } });
  logEvent('code_reissued_by_adviser', { studentId });
  return r;
}
```

- [ ] **Step 6: Wire the callable** — in `functions/index.js` add the import after the `codes.js` import:

```js
import { reissueClassActivationCode } from './src/handlers/adviserSlips.js';
```

and after `export const getStudentPhotoFn = photoCall(getStudentPhoto);`:

```js
// Advisers make a new parent activation slip for a learner in their class, no approval (spec 2026-12-04).
export const reissueClassActivationCodeFn = schoolCall(reissueClassActivationCode);
```

- [ ] **Step 7: Run the tests**

Run: `npx firebase emulators:exec --only firestore,auth "node scripts/syncShared.mjs && cd functions && npx vitest run --no-file-parallelism test/emulator/adviserSlips.test.js test/emulator/codes.test.js"`
Expected: PASS (both files; `codes.test.js` proves `issueCodeFor` is unchanged).

- [ ] **Step 8: Commit**

```bash
git add functions/src/handlers/codes.js functions/src/handlers/adviserSlips.js functions/src/callable.js functions/index.js functions/test/emulator/adviserSlips.test.js
git commit -m "Let class advisers make a new activation slip without approval"
```

---

### Task 3: Parent slip image

**Files:**
- Modify: `parent/package.json`, `parent/package-lock.json`
- Create: `parent/src/lib/slipImage.js`, `parent/src/lib/slipImage.test.js`

**Interfaces:**
- Consumes: `activationUrl`, `formatCodeForPrint`, `slipInstructions` (Task 1).
- Produces: `SLIP_PX = { width: 970, height: 390 }`; `slipContent(slip, portalUrl) → { url, name, meta, code, note }`; `wrapLines(measure, text, maxWidth) → string[]`; `async slipCanvas(slip, portalUrl, doc = document) → HTMLCanvasElement`; `slipFileName(slip) → string`; `async canvasFile(canvas, name) → File`.

- [ ] **Step 1: Add `qrcode` to the Parent App** — add `"qrcode": "^1.5.4"` to `parent/package.json` `dependencies` (alphabetical, after `jsqr`). Refresh the lock file outside the worktree (memory `worktree-node-modules-junctions`):

```powershell
$scratch = Join-Path $env:TEMP "parent-lock-$(Get-Random)"; New-Item -ItemType Directory $scratch | Out-Null
Copy-Item parent/package.json, parent/package-lock.json $scratch
npm install --package-lock-only --prefix $scratch
Copy-Item (Join-Path $scratch 'package-lock.json') parent/package-lock.json
```

Expected: `parent/package-lock.json` gains `node_modules/qrcode` and its dependencies. The worktree's `parent/node_modules` junction already resolves `qrcode` through the main checkout's root `node_modules` (SIMS depends on it); the main checkout gets it on its next `npm ci` in `parent/`.

- [ ] **Step 2: Write the failing test** — `parent/src/lib/slipImage.test.js`

```js
import { describe, expect, it } from 'vitest';
import { slipContent, slipFileName, wrapLines, SLIP_PX } from './slipImage.js';

const slip = { studentId: 'S1', name: 'Cruz, Ana B.', lrn: '100000000001', sectionLabel: 'Grade 7 – Rizal', schoolYear: '2026-2027', code: 'K7M4P2XQ' };

describe('slipContent', () => {
  it('holds the same words and link as the SIMS slip, name in capitals', () => {
    expect(slipContent(slip, 'https://bnhs-parent.web.app')).toEqual({
      url: 'https://bnhs-parent.web.app/activate?c=K7M4P2XQ',
      name: 'CRUZ, ANA B.',
      meta: 'Grade 7 – Rizal · LRN 100000000001',
      code: 'K7M4-P2XQ',
      note: expect.stringContaining('Valid SY 2026-2027'),
    });
  });
});

describe('wrapLines', () => {
  const measure = (text) => text.length * 10;
  it('breaks between words to fit the width', () => {
    expect(wrapLines(measure, 'one two three four', 90)).toEqual(['one two', 'three', 'four']);
  });
  it('keeps a word longer than the width on its own line', () => {
    expect(wrapLines(measure, 'abcdefghijkl x', 50)).toEqual(['abcdefghijkl', 'x']);
  });
});

it('names the file by LRN and sizes the slip like SIMS (97 × 39 mm at 10 px/mm)', () => {
  expect(slipFileName(slip)).toBe('activation-slip-100000000001.png');
  expect(SLIP_PX).toEqual({ width: 970, height: 390 });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npm --prefix parent test -- src/lib/slipImage.test.js`
Expected: FAIL — cannot find `./slipImage.js`.

- [ ] **Step 4: Write the implementation** — `parent/src/lib/slipImage.js`

```js
// One parent activation slip as a picture (spec 2026-12-04 Part 2): the same size, words and QR link
// as a SIMS slip, so it can be saved, shared or printed from a phone. qrcode loads only when a slip is made.
import { activationUrl, formatCodeForPrint, slipInstructions } from '../../../shared/activationSlip.js';

// A SIMS slip cell is 97 × 39 mm (half of A4's printable width by SLIP_ROW_MM); 10 px per mm.
export const SLIP_PX = { width: 970, height: 390 };
const PAD = 30;
const QR = 260;
const TEXT_X = PAD + QR + 30;
const TEXT_W = SLIP_PX.width - TEXT_X - PAD;
const INK = '#12313A';
const MUTED = '#444444';

export const slipContent = (slip, portalUrl) => ({
  url: activationUrl(portalUrl, slip.code),
  name: String(slip.name ?? '').toUpperCase(),
  meta: `${slip.sectionLabel} · LRN ${slip.lrn}`,
  code: formatCodeForPrint(slip.code),
  note: slipInstructions(portalUrl, slip.schoolYear),
});

export const slipFileName = (slip) => `activation-slip-${slip.lrn}.png`;

// Greedy word wrap; `measure(text)` is the drawn width of the text.
export function wrapLines(measure, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function drawSlip(ctx, content, qr) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, SLIP_PX.width, SLIP_PX.height);
  ctx.strokeStyle = '#999999';
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, SLIP_PX.width - 3, SLIP_PX.height - 3);
  ctx.setLineDash([]);
  ctx.drawImage(qr, PAD, (SLIP_PX.height - QR) / 2, QR, QR);
  ctx.textBaseline = 'top';
  let y = PAD;
  const write = (text, font, color, lineHeight, maxLines) => {
    ctx.font = font; ctx.fillStyle = color;
    for (const line of wrapLines((t) => ctx.measureText(t).width, text, TEXT_W).slice(0, maxLines)) { ctx.fillText(line, TEXT_X, y); y += lineHeight; }
  };
  write(content.name, '700 34px Inter, system-ui, sans-serif', INK, 40, 2);
  write(content.meta, '24px Inter, system-ui, sans-serif', MUTED, 30, 1);
  y += 6;
  write(content.code, '700 56px ui-monospace, Menlo, Consolas, monospace', INK, 66, 1);
  write(content.note, '20px Inter, system-ui, sans-serif', MUTED, 25, 4);
}

export async function slipCanvas(slip, portalUrl, doc = document) {
  const { default: QRCode } = await import('qrcode');
  const content = slipContent(slip, portalUrl);
  const qr = doc.createElement('canvas');
  await QRCode.toCanvas(qr, content.url, { margin: 0, width: QR });
  const canvas = doc.createElement('canvas');
  canvas.width = SLIP_PX.width; canvas.height = SLIP_PX.height;
  drawSlip(canvas.getContext('2d'), content, qr);
  return canvas;
}

export const canvasFile = (canvas, name) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(new File([blob], name, { type: 'image/png' })) : reject(new Error('The slip image could not be made.'))), 'image/png');
});
```

- [ ] **Step 5: Run the tests**

Run: `npm --prefix parent test -- src/lib/slipImage.test.js`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add parent/package.json parent/package-lock.json parent/src/lib/slipImage.js parent/src/lib/slipImage.test.js
git commit -m "Draw a parent activation slip as an image in the Parent App"
```

---

### Task 4: "New activation slip" in the Parent App

**Files:**
- Create: `parent/src/screens/school/NewSlipSheet.jsx`, `parent/src/screens/school/NewSlipSheet.test.js`
- Modify: `parent/src/screens/school/LearnerHistory.jsx`, `parent/src/screens/school/ClassTab.css`, `parent/src/strings.js`

**Interfaces:**
- Consumes: `reissueClassActivationCodeFn` (Task 2), `SLIP_REASONS`, `slipReasonText`, `SLIP_REASON_MAX` (Task 1), `slipCanvas`, `slipFileName`, `canvasFile` (Task 3), `saveWithFallback` (`parent/src/lib/sf2.js`), `schoolError` (`parent/src/lib/school.js`), `Sheet`, `Btn`, `Banner`.
- Produces: default `NewSlipSheet({ studentId, displayName, onClose })`; named `SlipReasonForm`, `SlipResult` (pure, for tests).

- [ ] **Step 1: Add the strings** — in `parent/src/strings.js`, before the closing `};`:

```js
  newSlipButton: 'New activation slip',
  newSlipTitle: 'New activation slip',
  newSlipWarning: 'The current slip for {name} will stop working. Parents already linked stay linked.',
  newSlipReason: 'Why is a new slip needed?',
  newSlipOther: 'Reason',
  newSlipMake: 'Make new slip',
  newSlipMaking: 'Making…',
  newSlipReady: 'New slip ready. The old slip no longer works.',
  newSlipOnce: 'This code is shown only now. Save or print it before you close.',
  newSlipSave: 'Save image',
  newSlipPrint: 'Print',
  newSlipSaved: 'Saved.',
  newSlipImageFailed: 'The slip image could not be made. The code above still works.',
  newSlipDone: 'Done',
```

- [ ] **Step 2: Write the failing test** — `parent/src/screens/school/NewSlipSheet.test.js`

```js
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import { SlipReasonForm, SlipResult } from './NewSlipSheet.jsx';

vi.mock('../../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

const form = (props) => renderToStaticMarkup(createElement(SlipReasonForm, {
  displayName: 'CRUZ, ANA B.', choice: '', other: '', busy: false, error: '', onChoice() {}, onOther() {}, onMake() {}, onClose() {}, ...props,
}));
const makeButton = (html) => html.match(/<button[^>]*class="p-btn p-btn--solid[^>]*>[^<]*<\/button>/)?.[0] || '';

describe('SlipReasonForm', () => {
  it('warns that the old slip stops working and linked parents stay linked', () => {
    expect(form()).toContain(S.newSlipWarning.replace('{name}', 'CRUZ, ANA B.'));
  });
  it('offers the four reasons and holds the button until one is chosen', () => {
    const html = form();
    for (const label of ['Lost', 'Damaged', 'Not received', 'Other']) expect(html).toContain(label);
    expect(makeButton(html)).toContain('disabled=""');
    expect(makeButton(form({ choice: 'lost' }))).not.toContain('disabled=""');
  });
  it('asks for text with Other and holds the button while it is empty', () => {
    expect(form()).not.toContain(S.newSlipOther);
    expect(form({ choice: 'other' })).toContain(S.newSlipOther);
    expect(makeButton(form({ choice: 'other', other: ' ' }))).toContain('disabled=""');
    expect(makeButton(form({ choice: 'other', other: 'Torn' }))).not.toContain('disabled=""');
  });
  it('shows the server refusal', () => {
    expect(form({ choice: 'lost', error: 'All guardian and adviser slots are linked.' })).toContain('All guardian and adviser slots are linked.');
  });
});

describe('SlipResult', () => {
  const slip = { studentId: 'S1', name: 'Cruz, Ana B.', lrn: '100000000001', sectionLabel: 'Grade 7 – Rizal', schoolYear: '2026-2027', code: 'K7M4P2XQ' };
  const result = (props) => renderToStaticMarkup(createElement(SlipResult, { slip, image: 'data:image/png;base64,AAAA', busy: false, message: '', imageError: false, onSave() {}, onPrint() {}, onClose() {}, ...props }));
  it('shows the code, says it is shown only now, and offers Save image and Print', () => {
    const html = result();
    expect(html).toContain('K7M4-P2XQ');
    expect(html).toContain(S.newSlipOnce);
    expect(html).toContain(S.newSlipSave);
    expect(html).toContain(S.newSlipPrint);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
  });
  it('still shows the code when the image failed', () => {
    const html = result({ image: '', imageError: true });
    expect(html).toContain('K7M4-P2XQ');
    expect(html).toContain(S.newSlipImageFailed);
    expect(html).not.toContain(S.newSlipSave);
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npm --prefix parent test -- src/screens/school/NewSlipSheet.test.js`
Expected: FAIL — cannot find `./NewSlipSheet.jsx`.

- [ ] **Step 4: Write the sheet** — `parent/src/screens/school/NewSlipSheet.jsx`

```jsx
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import S from '../../strings.js';
import { callable } from '../../firebase.js';
import { schoolError } from '../../lib/school.js';
import { saveWithFallback } from '../../lib/sf2.js';
import { canvasFile, slipCanvas, slipFileName } from '../../lib/slipImage.js';
import { SLIP_REASONS, SLIP_REASON_MAX, formatCodeForPrint, slipReasonText } from '../../../../shared/activationSlip.js';
import { Banner, Btn } from '../../components/ui.jsx';
import Sheet from '../../components/Sheet.jsx';

// Step one: the warning and the reason. Kept apart from the portal so it renders on its own in tests.
export function SlipReasonForm({ displayName, choice, other, busy, error, onChoice, onOther, onMake, onClose }) {
  const ready = Boolean(slipReasonText(choice, other));
  return (
    <>
      <Banner tone="warn">{S.newSlipWarning.replace('{name}', displayName)}</Banner>
      <fieldset className="slip-reasons" disabled={busy}>
        <legend>{S.newSlipReason}</legend>
        {SLIP_REASONS.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="slip-reason" value={value} checked={choice === value} onChange={() => onChoice(value)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {choice === 'other' && (
        <label className="p-field">
          <span className="p-field-label">{S.newSlipOther}</span>
          <input className="p-input" maxLength={SLIP_REASON_MAX - 'Other: '.length} value={other} disabled={busy} onChange={(e) => onOther(e.target.value)} />
        </label>
      )}
      {error && <Banner tone="danger">{error}</Banner>}
      <div className="pass-foot">
        <Btn variant="ghost" disabled={busy} onClick={onClose}>{S.requestsClose}</Btn>
        <Btn disabled={busy || !ready} onClick={onMake}>{busy ? S.newSlipMaking : S.newSlipMake}</Btn>
      </div>
    </>
  );
}

// Step two: the new slip. The code is always shown in text, so a failed image never loses it.
export function SlipResult({ slip, image, busy, message, imageError, onSave, onPrint, onClose }) {
  return (
    <>
      <Banner>{S.newSlipReady}</Banner>
      <p className="slip-code-text" aria-label="Activation code">{formatCodeForPrint(slip.code)}</p>
      {image && <img className="slip-preview" src={image} alt={`Activation slip for ${slip.name}`} />}
      {imageError && <Banner tone="warn">{S.newSlipImageFailed}</Banner>}
      <Banner tone="warn">{S.newSlipOnce}</Banner>
      {message && <p className="class-note" role="status">{message}</p>}
      <div className="pass-foot">
        {image && <Btn variant="ghost" disabled={busy} onClick={onSave}>{S.newSlipSave}</Btn>}
        {image && <Btn variant="ghost" disabled={busy} onClick={onPrint}>{S.newSlipPrint}</Btn>}
        <Btn disabled={busy} onClick={onClose}>{S.newSlipDone}</Btn>
      </div>
    </>
  );
}

// A class adviser makes a new parent activation slip for one learner (spec 2026-12-04 Part 2). No
// approval: the server revokes the old slip and returns the new code once.
export default function NewSlipSheet({ studentId, displayName, onClose }) {
  const [choice, setChoice] = useState('');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [slip, setSlip] = useState(null);
  const [image, setImage] = useState('');
  const [imageError, setImageError] = useState(false);
  const [message, setMessage] = useState('');
  const canvas = useRef(null);
  const lock = useRef(false);

  const make = async () => {
    const reason = slipReasonText(choice, other);
    if (!reason || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const { data } = await callable('reissueClassActivationCodeFn')({ studentId, reason });
      setSlip(data.slip);
      try {
        canvas.current = await slipCanvas(data.slip, window.location.origin);
        setImage(canvas.current.toDataURL('image/png'));
      } catch { setImageError(true); }
    } catch (e) { setError(schoolError(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  const save = async () => {
    if (!canvas.current || lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const outcome = await saveWithFallback(await canvasFile(canvas.current, slipFileName(slip)));
      if (outcome === 'shared' || outcome === 'downloaded') setMessage(S.newSlipSaved);
    } catch { setMessage(S.newSlipImageFailed); }
    finally { lock.current = false; setBusy(false); }
  };

  return (
    <Sheet title={S.newSlipTitle} hint={displayName} busy={busy} onClose={onClose}>
      {slip
        ? <SlipResult slip={slip} image={image} busy={busy} message={message} imageError={imageError} onSave={save} onPrint={() => window.print()} onClose={onClose} />
        : <SlipReasonForm displayName={displayName} choice={choice} other={other} busy={busy} error={error}
          onChoice={setChoice} onOther={setOther} onMake={make} onClose={onClose} />}
      {image && createPortal(<div className="slip-print-root"><img src={image} alt="" /></div>, document.body)}
    </Sheet>
  );
}
```

- [ ] **Step 5: Add the styles** — append to `parent/src/screens/school/ClassTab.css`:

```css
/* New activation slip (spec 2026-12-04). */
.slip-reasons { border: 0; margin: 12px 0; padding: 0; display: grid; gap: 8px; }
.slip-reasons legend { font-weight: 600; margin-bottom: 6px; }
.slip-reasons label { display: flex; align-items: center; gap: 10px; min-height: 44px; }
.slip-code-text { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 28px; font-weight: 700; letter-spacing: 0.12em; text-align: center; margin: 12px 0; }
.slip-preview { display: block; width: 100%; height: auto; border-radius: 8px; margin: 8px 0; }
.slip-print-root { display: none; }
@media print {
  @page { size: A4 portrait; margin: 8mm; }
  body > *:not(.slip-print-root) { display: none !important; }
  .slip-print-root { display: block; }
  .slip-print-root img { display: block; width: 97mm; height: 39mm; }
}
```

- [ ] **Step 6: Add the link on the learner screen** — in `parent/src/screens/school/LearnerHistory.jsx`:

Add the lazy import next to `RemoveLearnerSheet`:

```jsx
const NewSlipSheet = lazy(() => import('./NewSlipSheet.jsx'));
```

Add state next to `removeOpen`:

```jsx
  const [slipOpen, setSlipOpen] = useState(false);
```

Add a preload next to the `RemoveLearnerSheet` preload effect:

```jsx
  useEffect(() => { import('./NewSlipSheet.jsx').catch(() => {}); }, []);
```

Inside `<div className="learner-history">`, directly after the `{requests.requests && ( … )}` block, add:

```jsx
            <div className="learner-actions">
              <button type="button" className="class-link" onClick={() => setSlipOpen(true)}>{S.newSlipButton}</button>
            </div>
```

After the `{removeOpen && learner && ( … )}` block, add:

```jsx
      {slipOpen && learner && (
        <Suspense fallback={null}>
          <NewSlipSheet studentId={studentId} displayName={learner.displayName} onClose={() => setSlipOpen(false)} />
        </Suspense>
      )}
```

- [ ] **Step 7: Run the Parent tests**

Run: `npm --prefix parent test`
Expected: PASS (all files, including `strings.test.js` and the new sheet test).

- [ ] **Step 8: Commit**

```bash
git add parent/src/screens/school/NewSlipSheet.jsx parent/src/screens/school/NewSlipSheet.test.js parent/src/screens/school/LearnerHistory.jsx parent/src/screens/school/ClassTab.css parent/src/strings.js
git commit -m "Add New activation slip to the adviser's learner screen"
```

---

### Task 5: Whole-change verification

**Files:** none changed unless a check fails.

- [ ] **Step 1: SIMS unit tests** — Run: `npm test` — Expected: PASS.
- [ ] **Step 2: Functions unit tests** — Run: `node scripts/syncShared.mjs; npm --prefix functions test` — Expected: PASS.
- [ ] **Step 3: Functions emulator suite (about 15 minutes, run in the background)** — Run: `npm run test:functions` — Expected: PASS.
- [ ] **Step 4: Parent build and size** — load `VITE_*` from the main checkout's `parent/.env` into this process only (never copy or print it), then run `npm --prefix parent run build; npm --prefix parent run size` — Expected: build succeeds; size under 260 KB and `qrcode` absent from the eager chunks (it appears only in a lazy chunk).
- [ ] **Step 5: Browser check on the emulator** — follow memory `emulator-browser-check`: sign in as an adviser of a seeded section, open a learner, make a slip with reason Lost, confirm the image shows, Save image downloads `activation-slip-<LRN>.png`, Print preview shows one 97 × 39 mm slip and no app chrome, and the code from the first slip is refused by `activateCodeFn` after a second slip is made.
- [ ] **Step 6: Commit any fixes** with a message naming what the check found.

Release (after merge, not part of this plan): functions first (`reissueClassActivationCodeFn` only), then SIMS from the documented release tree (only `slipLayout.js` changed; output identical), then `npm run deploy:parent` with the byte check and a record under `docs/audits/deployments/`.
