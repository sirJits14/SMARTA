# Adviser Pass Printing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let class advisers save as PDF or print, from the Parent App, the temporary ID passes that an administrator or Grade Level Coordinator approved, four to an A4 page.

**Architecture:** `temp_pass_requests` gains `method` (`self` or `office`) and the status `approved`. One new staff callable approves (and issues the code); one new adviser callable returns what the cards need, re-checking everything each time. The card artwork becomes one ordered list of shapes in `shared/`, drawn as SVG by SIMS and on a canvas by the Parent App, which turns pages into JPEGs used for both the PDF and the printout.

**Tech Stack:** Firebase Functions v2 + Firestore, React 19 + Vite (SIMS root app and `parent/`), plain JS in `shared/`, Canvas 2D, `qrcode` (already a dependency of both apps), Vitest (`renderToStaticMarkup`, no DOM), Firebase emulators.

Spec: `docs/superpowers/specs/2026-12-10-adviser-pass-printing-design.md`.

## Global Constraints

- `method` missing means `office`. Existing requests and an older Parent App must behave exactly as before.
- Approve and decline of `self` requests: `admin` (every grade) and `glc` (own grade) only. `logistic` sees them and can do nothing with them.
- A `self` request goes `pending` → `approved` | `declined` | `withdrawn`, never `printed`. An `office` request never becomes `approved`.
- The pass code reaches only the adviser who filed the approved request, only through `getApprovedTempPassesFn`, only while printable. No code in lists, notices, audit rows or logs.
- Approving a Lost request replaces the code; Damaged and New keep an active one.
- Page: A4 portrait, 2 × 2, cards 85 × 134.8 mm, 4 mm gaps, 18 mm from the left edge and 8 mm from the top. Unused spaces stay blank.
- Notice, exactly: title `Temporary pass approved`, body `Temporary pass for {name} is approved. You can print it now.`
- "Disable requests" stops new requests of both kinds and nothing else.
- No new dependencies; never run `npm install` in a worktree (`node_modules` folders are junctions). No rules, index or kiosk change.
- All Parent App copy lives in `parent/src/strings.js`; no string may contain `location`, `tracking` or `live` (also inside other words). Parent initial load stays under 260 KB. Keep the theme choice only in Settings > Appearance and the Sessions calendar button icon-only.
- Work on branch `claude/adviser-pass-printing`. Commit with `git -c gc.auto=0 -c maintenance.auto=false commit` (OneDrive locks make Git's auto cleanup prompt forever) and end every message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push.
- Never kill processes by name.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `shared/tempPassCard.js` | create | Card artwork as ordered shapes, text fitting, page positions, QR options |
| `src/components/TempPassPrintable.jsx` | modify | Draw the shared shapes as SVG |
| `src/lib/tempPass.js` | modify | Re-export the moved helpers; new skip texts |
| `shared/tempPass.js` | modify | `canApprovePasses` |
| `shared/tempPassRequests.js` | modify | `method`, `approved`, the approval notice |
| `functions/src/handlers/tempPassRequests.js`, `functions/index.js`, `functions/src/callable.js` | modify | Approval, opening approved passes, office calls skip `self` |
| `src/data/tempPasses.js` | modify | Call the approval |
| `src/pages/idCards/ApprovePasses.jsx` | create | Approve button, Lost confirmation, result |
| `src/pages/idCards/PassRequestsTab.jsx`, `TempPassesTab.jsx` | modify | Approved filter, badges, separate selections |
| `parent/src/lib/passCanvas.js` | create | Draw cards and pages on a canvas |
| `parent/src/lib/jpegPdf.js` | create | Wrap page JPEGs in a PDF |
| `parent/src/lib/passPages.js` | create | Fetch approved passes, photos and QR codes; produce pages and the PDF |
| `parent/src/lib/printRoot.js` | create | Print-only layer switch, shared with the activation slip |
| `parent/src/assets/bnhs_logo.png` | create | Copy of the SIMS school logo |
| `parent/src/screens/school/PassPrintView.jsx` | create | "Ready to print" view |
| `parent/src/screens/school/PassRequestSheet.jsx`, `parent/src/lib/passRequests.js`, `parent/src/strings.js`, `ClassTab.css` | modify | Printing choice, third view, statuses |
| `docs/releases/2026-12-10-adviser-pass-printing/README.md` | create | Release checklist |

---

### Task 1: One card definition for both apps

**Files:**
- Create: `shared/tempPassCard.js`, `shared/tempPassCard.test.js`
- Modify: `src/components/TempPassPrintable.jsx`, `src/lib/tempPass.js`, `src/pages/idCards/usePassPrinting.js`
- Test: `src/components/TempPassPrintable.test.js` (plus its generated `__snapshots__` file)

**Interfaces:**
- Consumes: nothing.
- Produces, from `shared/tempPassCard.js`:
  - `PASSES_PER_SHEET = 4`, `CARD = { width: 591, height: 937 }`, `CARD_MM = { width: 85, height: 134.8 }`, `PAGE_MM = { width: 210, height: 297 }`, `SLOTS_MM: {x, y}[4]`, `PASS_QR_OPTIONS`
  - `fitText(text, maxWidth, fontSize)`, `chunkSheets(items)`, `passSectionLine(section)` (moved unchanged)
  - `passCardShapes({ name, sectionLine, lrn, principalName, principalTitle, hasPhoto }): Shape[]` in drawing order, where a Shape is one of
    `{ type: 'rect', x?, y?, width, height, fill, stroke?, strokeWidth?, dash? }`,
    `{ type: 'path', d, fill }`,
    `{ type: 'image', image: 'logo'|'photo'|'qr', x, y, width, height }`,
    `{ type: 'text', text, x, y, fontSize, fill, fontWeight?, anchor?: 'middle', letterSpacing?, rotate?, maxWidth?, pinned? }`.

- [ ] **Step 1: Record today's SIMS card before touching it**

In `src/components/TempPassPrintable.test.js`, append:

```js
// The card is drawn from shared/tempPassCard.js. These snapshots were recorded from the hand-written
// SVG it replaced: attribute order is ignored, everything else must stay the same.
describe('card artwork', () => {
  const sorted = (html) => html.replace(/<(\w+)((?:\s[\w:-]+="[^"]*")+)/g,
    (_, tag, attrs) => `<${tag} ${attrs.match(/[\w:-]+="[^"]*"/g).sort().join(' ')}`).replaceAll('><', '>\n<');
  const card = (over) => sorted(renderToStaticMarkup(h(TempPassCard, { ...props, ...over })));
  it('with a photo', () => { expect(card()).toMatchSnapshot(); });
  it('without a photo', () => { expect(card({ photoSrc: null })).toMatchSnapshot(); });
  it('with long texts', () => {
    expect(card({ name: 'DELA CRUZ-VILLANUEVA, MARIA CRISTINA ANGELICA S. III', sectionLine: 'GRADE 12 – SAINT LORENZO RUIZ · TVL-ICT',
      principalName: 'Maria Cristina Dela Cruz-Villanueva' })).toMatchSnapshot();
  });
});
```

Run: `npx vitest run src/components/TempPassPrintable.test.js`
Expected: PASS, "3 snapshots written". Open `src/components/__snapshots__/TempPassPrintable.test.js.snap` and confirm it holds three full cards. Do not run with `-u` again in this task.

- [ ] **Step 2: Write the failing shared test**

Create `shared/tempPassCard.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { CARD, CARD_MM, PAGE_MM, PASSES_PER_SHEET, SLOTS_MM, passCardShapes } from './tempPassCard.js';

const pass = { name: 'CRUZ, JUAN D.', sectionLine: 'GRADE 11 – RIZAL · STEM', lrn: '123456789012', principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV', hasPhoto: true };
const images = (shapes) => shapes.filter((s) => s.type === 'image').map((s) => s.image);
const texts = (shapes) => shapes.filter((s) => s.type === 'text').map((s) => s.text);

describe('page positions', () => {
  it('places four cards two by two, centred across A4 with 8 mm above', () => {
    expect(SLOTS_MM).toHaveLength(PASSES_PER_SHEET);
    expect(SLOTS_MM[0]).toEqual({ x: 18, y: 8 });
    expect(SLOTS_MM[1]).toEqual({ x: 107, y: 8 });
    expect(SLOTS_MM[2].x).toBe(18);
    expect(SLOTS_MM[2].y).toBeCloseTo(146.8, 6);
    const last = SLOTS_MM[3];
    expect(PAGE_MM.width - last.x - CARD_MM.width).toBeCloseTo(18, 6);
    expect(last.y + CARD_MM.height).toBeLessThan(PAGE_MM.height - 8);
  });
  it('keeps the photo area one inch wide', () => {
    const photo = passCardShapes(pass).find((s) => s.image === 'photo');
    expect((photo.width * CARD_MM.width) / CARD.width).toBeCloseTo(25.4, 0);
  });
});

describe('passCardShapes', () => {
  it('starts with the card background and draws the QR over its white square', () => {
    const shapes = passCardShapes(pass);
    expect(shapes[0]).toMatchObject({ type: 'rect', width: CARD.width, height: CARD.height });
    expect(shapes.findIndex((s) => s.image === 'qr')).toBeGreaterThan(shapes.findIndex((s) => s.type === 'rect' && s.width === 250));
  });
  it('holds the learner and the principal, in capitals', () => {
    expect(texts(passCardShapes(pass))).toEqual(expect.arrayContaining(['CRUZ, JUAN D.', 'GRADE 11 – RIZAL · STEM', 'LRN: 123456789012', 'PAUL O. ORONG', 'SECONDARY PRINCIPAL IV', 'BNHS ID PASS']));
  });
  it('swaps the photo for a dashed frame when there is none', () => {
    expect(images(passCardShapes(pass))).toEqual(['logo', 'photo', 'qr']);
    const shapes = passCardShapes({ ...pass, hasPhoto: false });
    expect(images(shapes)).toEqual(['logo', 'qr']);
    expect(texts(shapes)).toContain('Attach 1×1 photo');
    expect(shapes.find((s) => s.dash)).toMatchObject({ x: 209, y: 190, width: 177, height: 177 });
  });
  it('pins a long name to its box', () => {
    const long = passCardShapes({ ...pass, name: 'A'.repeat(60) }).find((s) => s.text === 'A'.repeat(60));
    expect(long).toMatchObject({ maxWidth: 551, pinned: true });
  });
});
```

Run: `npx vitest run shared/tempPassCard.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Create the shared definition**

Create `shared/tempPassCard.js`:

```js
// The temporary ID pass as an ordered list of shapes (spec 2026-12-10). SIMS draws it as SVG and the
// Parent App on a canvas, so a pass printed by an adviser is the same card as one printed at the office.
// Artwork: docs/superpowers/specs/assets/2026-11-27-temp-id-pass-reference.png, on a 591 × 937 canvas
// (the CR80 card's proportions) printed at 85 × 134.8 mm, so the 177-unit photo area is 1 × 1 inch.
export const CARD = { width: 591, height: 937 };
export const CARD_MM = { width: 85, height: 134.8 };
export const PAGE_MM = { width: 210, height: 297 };
export const PASSES_PER_SHEET = 4;
const GAP_MM = 4;
const TOP_MM = 8;
const LEFT_MM = (PAGE_MM.width - 2 * CARD_MM.width - GAP_MM) / 2;
// The top-left corner of each card on an A4 page: the same places as TEMP_PASS_PRINT_STYLES in SIMS.
export const SLOTS_MM = [0, 1, 2, 3].map((i) => ({
  x: LEFT_MM + (i % 2) * (CARD_MM.width + GAP_MM), y: TOP_MM + Math.floor(i / 2) * (CARD_MM.height + GAP_MM),
}));
export const PASS_QR_OPTIONS = { errorCorrectionLevel: 'M', margin: 2, width: 420 };

const INK = '#0A0A0A';
const NOTE = [
  'Note: This temporary ID pass is issued',
  'only to students without an official ID',
  'card and expires once the official ID is',
  'issued.',
];
const PHOTO = { x: 209, y: 190, width: 177, height: 177 };
const QR = { x: 19, y: 610, width: 250, height: 250 };

// A rough width (0.66 em per character) decides whether to shrink; when it does,
// textLength makes the renderer guarantee the fit whatever the real glyphs.
export function fitText(text, maxWidth, fontSize) {
  const length = String(text ?? '').length;
  if (!length || length * fontSize * 0.66 <= maxWidth) return { fontSize };
  return { fontSize: Math.max(fontSize * 0.6, maxWidth / (length * 0.66)), textLength: maxWidth };
}

export function chunkSheets(items) {
  const sheets = [];
  for (let i = 0; i < items.length; i += PASSES_PER_SHEET) sheets.push(items.slice(i, i + PASSES_PER_SHEET));
  return sheets;
}

export const passSectionLine = (section) =>
  `GRADE ${section.gradeLevel} – ${section.name}${section.strand ? ` · ${section.strand}` : ''}`.toUpperCase();

// Centred text shrunk to its box (fitText). Letter spacing counts as part of
// each character's width and shrinks with the font.
function fitted(x, y, text, maxWidth, fontSize, { fontWeight, letterSpacing = 0 } = {}) {
  const fit = fitText(text, maxWidth * (0.66 / (0.66 + letterSpacing / fontSize)), fontSize);
  return { type: 'text', text, x, y, anchor: 'middle', fontSize: fit.fontSize, fontWeight, fill: INK,
    letterSpacing: letterSpacing ? letterSpacing * (fit.fontSize / fontSize) : undefined, maxWidth, pinned: !!fit.textLength };
}

// In drawing order. A text with maxWidth must stay within it: stretched or squeezed to exactly that width
// when `pinned`, otherwise squeezed only if the real glyphs run wider.
export function passCardShapes({ name, sectionLine, lrn, principalName, principalTitle, hasPhoto }) {
  return [
    { type: 'rect', width: CARD.width, height: CARD.height, fill: '#FFF8F1' },
    // The green ends behind the 1 × 1 inch photo (x ≤ 386 from y 190), as in the reference.
    { type: 'path', d: 'M0 0H473V40C473 120 440 165 380 190V300H0Z', fill: '#00BF63' },
    { type: 'image', image: 'logo', x: 17, y: 38, width: 82, height: 82 },
    { type: 'text', text: 'BUKIDNON NATIONAL', x: 122, y: 75, fontSize: 28, fontWeight: '700', fill: INK },
    { type: 'text', text: 'HIGH SCHOOL', x: 122, y: 104, fontSize: 28, fontWeight: '700', fill: INK },
    { type: 'text', text: 'BNHS ID PASS', x: 519, y: 25, rotate: 90, fontSize: 60, fontWeight: '700', fill: INK, maxWidth: 411, pinned: true },
    ...(hasPhoto ? [{ type: 'image', image: 'photo', ...PHOTO }] : [
      { type: 'rect', ...PHOTO, fill: '#FFFFFF', stroke: '#555555', strokeWidth: 2, dash: [8, 6] },
      { type: 'text', text: 'Attach 1×1 photo', x: 297.5, y: 284, anchor: 'middle', fontSize: 16, fill: '#555555' },
    ]),
    // The vertical BNHS ID PASS runs down to y≈436 at x 514–568, so the name's capitals start below it.
    fitted(297, 474, name, 551, 46, { fontWeight: '700' }),
    fitted(297, 514, sectionLine, 540, 25, { letterSpacing: 5 }),
    fitted(297, 558, `LRN: ${lrn}`, 551, 32),
    { type: 'text', text: "STUDENT'S TEMPORARY QR CODE:", x: 18, y: 598, fontSize: 14, fill: INK },
    { type: 'rect', ...QR, fill: '#FFFFFF' },
    { type: 'image', image: 'qr', ...QR },
    fitted(430, 680, String(principalName ?? '').toUpperCase(), 280, 30, { fontWeight: '700' }),
    fitted(430, 704, String(principalTitle ?? '').toUpperCase(), 280, 14),
    ...NOTE.map((text, i) => ({ type: 'text', text, x: 284, y: 790 + i * 20, fontSize: 16, fontWeight: '700', fill: '#E53935', maxWidth: 290 })),
  ];
}
```

Run: `npx vitest run shared/tempPassCard.test.js`
Expected: PASS.

- [ ] **Step 4: Draw the SIMS card from it**

In `src/lib/tempPass.js`, delete `PASSES_PER_SHEET`, `fitText`, `chunkSheets` and `passSectionLine` with their comments, and add under the existing import:

```js
// The card itself and its page positions are shared with the Parent App.
export { PASSES_PER_SHEET, chunkSheets, fitText, passSectionLine } from '../../shared/tempPassCard.js';
```

In `src/pages/idCards/usePassPrinting.js`, delete the `QR_OPTIONS` constant, add `import { PASS_QR_OPTIONS } from '../../../shared/tempPassCard.js';` and use `PASS_QR_OPTIONS` in the `QRCode.toDataURL` call.

In `src/components/TempPassPrintable.jsx`, replace everything above `// passes: [{ studentId, name, ...` with:

```jsx
import { useLayoutEffect, useMemo, useRef } from 'react';
import logoUrl from '../assets/bnhs_logo.png?url';
import { CARD, chunkSheets, passCardShapes } from '../../shared/tempPassCard.js';
import { TEMP_PASS_PRINT_STYLES } from '../pages/tempPassPrintLayout.js';

export const TEMP_PASS_LOGO_URL = logoUrl;

// Text that must stay within maxWidth (when it has one). When `pinned`, textLength makes the
// renderer squeeze it to exactly that width; otherwise the drawn width is
// measured in the browser and pinned only if the real glyphs run wider.
function BoundedText({ maxWidth, pinned = false, children, ...attrs }) {
  const node = useRef(null);
  useLayoutEffect(() => {
    const el = node.current;
    if (pinned || !maxWidth || !el?.getComputedTextLength) return;
    el.removeAttribute('textLength');
    el.removeAttribute('lengthAdjust');
    if (el.getComputedTextLength() > maxWidth) {
      el.setAttribute('textLength', String(maxWidth));
      el.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
  }, [children, maxWidth, pinned]);
  return (
    <text ref={node} {...attrs} {...(pinned ? { textLength: maxWidth, lengthAdjust: 'spacingAndGlyphs' } : {})}>{children}</text>
  );
}

function Shape({ shape, images }) {
  const { type, x, y, width, height, fill } = shape;
  if (type === 'rect') return <rect {...{ x, y, width, height, fill }} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash?.join(' ')} />;
  if (type === 'path') return <path d={shape.d} fill={fill} />;
  if (type === 'image') {
    return <image href={images[shape.image]} {...{ x, y, width, height }} preserveAspectRatio={shape.image === 'photo' ? 'xMidYMid slice' : undefined} />;
  }
  const at = shape.rotate ? { transform: `translate(${x} ${y}) rotate(${shape.rotate})` } : { x, y };
  return (
    <BoundedText {...at} textAnchor={shape.anchor} fontSize={shape.fontSize} fontWeight={shape.fontWeight} fill={fill}
      letterSpacing={shape.letterSpacing} maxWidth={shape.maxWidth} pinned={shape.pinned}>{shape.text}</BoundedText>
  );
}

export function TempPassCard({ name, sectionLine, lrn, photoSrc, qrSrc, principalName, principalTitle }) {
  const images = { logo: logoUrl, photo: photoSrc, qr: qrSrc };
  return (
    <svg className="temp-pass-card" viewBox={`0 0 ${CARD.width} ${CARD.height}`} role="img" aria-label={`Temporary ID pass for ${name}`}
      xmlns="http://www.w3.org/2000/svg" fontFamily="Arial, Helvetica, sans-serif">
      {passCardShapes({ name, sectionLine, lrn, principalName, principalTitle, hasPhoto: !!photoSrc })
        .map((shape, i) => <Shape key={i} shape={shape} images={images} />)}
    </svg>
  );
}

```

- [ ] **Step 5: Prove nothing changed**

Run: `npx vitest run src/components/TempPassPrintable.test.js src/lib/tempPass.test.js src/pages/idCards shared`
Expected: PASS with no snapshot written, updated or obsolete. A snapshot difference means the card changed: fix the shape list, never the snapshot.

Then run `npm test`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add shared/tempPassCard.js shared/tempPassCard.test.js src/components/TempPassPrintable.jsx src/components/TempPassPrintable.test.js src/components/__snapshots__ src/lib/tempPass.js src/pages/idCards/usePassPrinting.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "refactor: one shared definition of the temporary pass card

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Approval and opening on the server

**Files:**
- Modify: `shared/tempPass.js`, `shared/tempPassRequests.js` and their tests
- Modify: `functions/src/callable.js` (`LIMITS`), `functions/src/handlers/tempPassRequests.js`, `functions/index.js`
- Test: `functions/test/emulator/tempPassRequests.test.js`

**Interfaces:**
- Consumes: `passSectionLine` from `shared/tempPassCard.js` (Task 1).
- Produces:
  - `canApprovePasses(profile): boolean` (`shared/tempPass.js`)
  - `PASS_PRINT_METHODS = ['self', 'office']`, `isSelfPrint(request): boolean`, `approvedNotice({ name })`, `'approved'` in `PASS_REQUEST_STATUSES` (`shared/tempPassRequests.js`)
  - `requestTempPassesFn` input gains `method`
  - `getTempPassRequestsFn` request rows gain `method: 'self'|'office'` and `printable: boolean`
  - `listTempPassRequestsFn` accepts status `approved`; rows gain `method`
  - `approveTempPassRequestsFn({ requestIds })` → `{ approved: [{ requestId, studentId }], skipped: [{ requestId, studentId, reason }] }`
  - `getApprovedTempPassesFn({ sectionId, requestIds })` → `{ passes: [{ requestId, studentId, name, sectionLine, lrn, code, hasPhoto }], skipped: [{ requestId, studentId, reason }], principalName, principalTitle }`
  - skip reasons: those of `passRequestBlocker`, `issueInTransaction`, plus `not-found`, `out-of-scope`, `not-pending`, `office-prints`, `adviser-prints`, `not-approved`, `replaced`

- [ ] **Step 1: Write the failing shared tests**

In `shared/tempPass.test.js`, add `canApprovePasses` to the import and append:

```js
describe('canApprovePasses', () => {
  it('is for administrators and grade level coordinators with a grade', () => {
    for (const profile of [{ role: 'admin' }, { role: 'glc', gradeLevel: 8 }]) expect(canApprovePasses(profile), JSON.stringify(profile)).toBe(true);
    for (const profile of [null, { role: 'logistic' }, { role: 'jhs_coord' }, { role: 'shs_coord' }, { role: 'teacher' }, { role: 'glc', gradeLevel: 13 }]) {
      expect(canApprovePasses(profile), JSON.stringify(profile)).toBe(false);
    }
  });
});
```

In `shared/tempPassRequests.test.js`, add `approvedNotice, isSelfPrint` to the import and append:

```js
describe('adviser printing', () => {
  it('treats a request without a method as office printing', () => {
    expect(isSelfPrint({ method: 'self' })).toBe(true);
    for (const request of [undefined, {}, { method: 'office' }, { method: 'other' }]) expect(isSelfPrint(request)).toBe(false);
  });
  it('tells the adviser the pass can be printed', () => {
    expect(approvedNotice({ name: 'Ana B. Cruz' })).toEqual({ title: 'Temporary pass approved', body: 'Temporary pass for Ana B. Cruz is approved. You can print it now.' });
  });
});
```

Run: `npx vitest run shared/tempPass.test.js shared/tempPassRequests.test.js`
Expected: FAIL (not functions).

- [ ] **Step 2: Add the shared rules**

`shared/tempPass.js`, after `canManagePasses`:

```js
// Who approves passes that advisers print themselves (spec 2026-12-10). The grades are passGrades().
// Logistic operators print at the office but do not approve.
export const canApprovePasses = (profile) => ['admin', 'glc'].includes(roleOf(profile)) && canManagePasses(profile);
```

`shared/tempPassRequests.js`: change `PASS_REQUEST_STATUSES` to `['pending', 'approved', 'printed', 'declined', 'withdrawn']`, add after it:

```js
// Who prints: the adviser, once approved ('self'), or the ID office. Requests from before this choice
// existed have no method and belong to the office.
export const PASS_PRINT_METHODS = ['self', 'office'];
export const isSelfPrint = (request) => request?.method === 'self';
```

and after `readyNotice`:

```js
export const approvedNotice = ({ name }) => ({
  title: 'Temporary pass approved',
  body: `Temporary pass for ${name} is approved. You can print it now.`,
});
```

Run the two test files again. Expected: PASS.

- [ ] **Step 3: Write the failing emulator tests**

In `functions/test/emulator/tempPassRequests.test.js`:

(a) Add `approveTempPassRequests, getApprovedTempPasses` to the handler import, and `approveTempPassRequestsFn, getApprovedTempPassesFn` to the `../../index.js` import.

(b) Three existing exact assertions gain the new fields: the saved document in "files one pending request per learner…" gains `method: 'office'`; the `result.requests[1]` object in "lists the class's learners…" gains `method: 'office', printable: false`; the `rows[0]` object in "lists pending requests of this year…" gains `method: 'office'`.

(c) Insert before `describe('callable wrappers', () => {`:

```js
describe('passes the adviser prints (spec 2026-12-10)', () => {
  const PRINCIPAL = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' };
  const selfFiled = async (studentId = 'S1', reason = 'new', uid = 'adv') => (await ask([item(studentId, reason)], uid, { method: 'self' })).created[0].requestId;
  const approve = (requestIds, who = 'admin') => approveTempPassRequests(printer(who), { requestIds });
  const open = (requestIds, uid = 'adv', sectionId = 'SEC1') => getApprovedTempPasses(school(uid), { sectionId, requestIds });
  const mine = async (id, uid = 'adv', sectionId = 'SEC1') => (await getTempPassRequests(school(uid), { sectionId })).requests.find((r) => r.id === id);
  const passOf = (studentId) => read(`temp_passes/${studentId}`);
  beforeEach(() => db().doc('settings/app').update(PRINCIPAL));

  describe('asking', () => {
    it('saves who prints, and treats a missing choice as the office', async () => {
      expect((await request(await selfFiled('S1'))).method).toBe('self');
      expect((await request(await filed('S3'))).method).toBe('office');
    });
    it('refuses any other choice and files nothing', async () => {
      for (const method of ['home', '', 1, null, {}]) await expect(ask([item('S1')], 'adv', { method })).rejects.toMatchObject({ code: 'invalid-argument' });
      expect(await all()).toEqual([]);
    });
  });

  describe('approving', () => {
    it('issues the pass, notifies the adviser and audits without the code', async () => {
      const id = await selfFiled('S1');
      expect(await approve([id])).toEqual({ approved: [{ requestId: id, studentId: 'S1' }], skipped: [] });
      const pass = await passOf('S1');
      expect(isTempPassCode(pass.code)).toBe(true);
      expect(await request(id)).toMatchObject({ status: 'approved', passCode: pass.code, decidedBy: staff.admin.email, decidedAt: expect.any(Timestamp) });
      const notice = await inbox('adv', id);
      expect(notice).toMatchObject({ type: 'temp_pass_request', requestId: id, status: 'approved', title: 'Temporary pass approved',
        body: 'Temporary pass for Ana B. Cruz is approved. You can print it now.' });
      const rows = await audits();
      expect(rows).toContainEqual(expect.objectContaining({ action: 'tempPassRequest.approved', actorUid: staff.admin.email, targetId: id,
        details: { studentId: 'S1', sectionId: 'SEC1', gradeLevel: 7 } }));
      expect(JSON.stringify([rows, notice])).not.toContain(pass.code);
    });
    it('is for administrators and the coordinator of the grade', async () => {
      const seven = await selfFiled('S1');
      for (const who of ['logistic', 'jhs']) await expect(approve([seven], who)).rejects.toMatchObject({ code: 'permission-denied' });
      expect(await approve([seven], 'glc8')).toEqual({ approved: [], skipped: [{ requestId: seven, studentId: '', reason: 'out-of-scope' }] });
      expect(await request(seven)).toMatchObject({ status: 'pending' });
      expect(await passOf('S1')).toBeUndefined();
      expect((await approve([seven], 'glc7')).approved).toHaveLength(1);
    });
    it('replaces a lost code at once and keeps a damaged one', async () => {
      await issueDirect(['S1', 'S3']);
      const before = { S1: (await passOf('S1')).code, S3: (await passOf('S3')).code };
      const lost = await selfFiled('S1', 'lost');
      const damaged = await selfFiled('S3', 'damaged');
      expect((await passOf('S1')).code).toBe(before.S1);
      await approve([lost, damaged]);
      expect((await passOf('S1')).code).not.toBe(before.S1);
      expect((await passOf('S3')).code).toBe(before.S3);
    });
    it('skips office requests, handled requests and learners who can no longer be requested', async () => {
      const office = await filed('S1');
      const handled = await selfFiled('S3');
      await approve([handled]);
      const code = (await passOf('S3')).code;
      const moved = await selfFiled('S2', 'new', 'adv2');
      await db().doc(`enrollments/S2_${year}`).update({ sectionId: 'SEC1' });
      const result = await approve([office, handled, moved, 'missing']);
      expect(result.approved).toEqual([]);
      expect(result.skipped).toEqual([
        { requestId: office, studentId: 'S1', reason: 'office-prints' }, { requestId: handled, studentId: 'S3', reason: 'not-pending' },
        { requestId: moved, studentId: 'S2', reason: 'not-in-class' }, { requestId: 'missing', studentId: '', reason: 'not-found' },
      ]);
      expect((await passOf('S3')).code).toBe(code);
      expect(await passOf('S2')).toBeUndefined();
    });
    it.each([['principalName'], ['principalTitle']])('is refused as a whole while %s is blank', async (field) => {
      const id = await selfFiled('S1');
      await db().doc('settings/app').update({ [field]: ' ' });
      await expect(approve([id])).rejects.toMatchObject({ code: 'failed-precondition' });
      expect(await request(id)).toMatchObject({ status: 'pending' });
    });
    it('still works while new requests are switched off', async () => {
      const id = await selfFiled('S1');
      await db().doc('settings/app').update({ passRequestsEnabled: false });
      expect((await approve([id])).approved).toHaveLength(1);
      expect((await open([id])).passes).toHaveLength(1);
    });
  });

  describe('the office and a self-print request', () => {
    it('never prepares or marks it', async () => {
      const id = await selfFiled('S1');
      expect(await fulfil([id])).toEqual({ issued: [], skipped: [{ requestId: id, studentId: 'S1', reason: 'adviser-prints' }] });
      expect(await markPrinted([id])).toEqual({ printed: 0 });
      await approve([id]);
      expect(await markPrinted([id])).toEqual({ printed: 0 });
      expect(await request(id)).toMatchObject({ status: 'approved' });
    });
    it('is declined only by those who could approve it', async () => {
      const id = await selfFiled('S1');
      await expect(decline(id, 'No', 'logistic')).rejects.toMatchObject({ code: 'permission-denied' });
      expect(await request(id)).toMatchObject({ status: 'pending' });
      await expect(decline(id, 'Official ID is ready', 'glc7')).resolves.toEqual({ ok: true });
      expect(await request(id)).toMatchObject({ status: 'declined', declineReason: 'Official ID is ready' });
    });
    it('can be withdrawn only while waiting', async () => {
      const a = await selfFiled('S1');
      await expect(withdrawTempPassRequest(school('adv'), { requestId: a })).resolves.toEqual({ ok: true });
      const b = await selfFiled('S1');
      await approve([b]);
      await expect(withdrawTempPassRequest(school('adv'), { requestId: b })).rejects.toMatchObject({ code: 'failed-precondition' });
    });
    it('lists waiting and approved ones to every pass printer, without codes', async () => {
      const a = await selfFiled('S1');
      const b = await selfFiled('S3');
      await approve([b]);
      expect((await list('logistic')).requests).toEqual([expect.objectContaining({ id: a, method: 'self' })]);
      const approved = await list('logistic', 'approved');
      expect(approved.requests).toEqual([expect.objectContaining({ id: b, status: 'approved', method: 'self' })]);
      expect(JSON.stringify(approved)).not.toContain((await passOf('S3')).code);
    });
  });

  describe('opening approved passes', () => {
    it('returns what the card prints, in the order asked, and audits each learner', async () => {
      const a = await selfFiled('S1');
      const b = await selfFiled('S3');
      await approve([a, b]);
      const result = await open([b, a]);
      expect(result).toEqual({
        ...PRINCIPAL, skipped: [],
        passes: [
          { requestId: b, studentId: 'S3', name: 'TEST, S3', sectionLine: 'GRADE 7 – RIZAL', lrn: 'lrn-S3', code: (await passOf('S3')).code, hasPhoto: false },
          { requestId: a, studentId: 'S1', name: expect.stringMatching(/^CRUZ, ANA/), sectionLine: 'GRADE 7 – RIZAL', lrn: '100000000001', code: (await passOf('S1')).code, hasPhoto: true },
        ],
      });
      const opened = (await audits()).filter((r) => r.action === 'tempPassRequest.opened');
      expect(opened.map((r) => r.targetId).sort()).toEqual([a, b].sort());
      expect(opened[0]).toMatchObject({ actorUid: advisers.adv.email });
      expect(JSON.stringify(opened)).not.toContain('BNHS-TP-');
    });
    it('can be opened again as often as needed', async () => {
      const id = await selfFiled('S1');
      await approve([id]);
      const first = await open([id]);
      expect(await open([id])).toEqual(first);
    });
    it('gives nothing for waiting, office, foreign or missing requests', async () => {
      const waiting = await selfFiled('S1');
      const office = await filed('S3');
      await fulfil([office]);
      const other = await selfFiled('S2', 'new', 'adv2');
      await approve([other]);
      const result = await open([waiting, office, other, 'missing']);
      expect(result.passes).toEqual([]);
      expect(result.skipped).toEqual([
        { requestId: waiting, studentId: 'S1', reason: 'not-approved' }, { requestId: office, studentId: 'S3', reason: 'not-approved' },
        { requestId: other, studentId: '', reason: 'not-found' }, { requestId: 'missing', studentId: '', reason: 'not-found' },
      ]);
      expect((await audits()).filter((r) => r.action === 'tempPassRequest.opened')).toEqual([]);
    });
    it.each([
      ['the official card is printed', () => db().doc('students/S1').update({ idCard: { printedAt: 1, lrn: '100000000001' } }), 'official-printed'],
      ['the pass is revoked', () => revokeTempPass(printer('admin'), { studentId: 'S1' }), 'replaced'],
      ['the pass is replaced', () => db().doc('temp_passes/S1').update({ code: 'BNHS-TP-ABCDEFGHJK' }), 'replaced'],
      ['the LRN changes', () => db().doc('students/S1').update({ lrn: '999999999999' }), 'replaced'],
      ['the learner moves to another class', () => db().doc(`enrollments/S1_${year}`).update({ sectionId: 'SEC2' }), 'not-in-class'],
      ['the learner is no longer active', () => db().doc('students/S1').update({ status: 'dropped' }), 'inactive'],
    ])('stops when %s', async (_, change, reason) => {
      const id = await selfFiled('S1');
      await approve([id]);
      expect(await mine(id)).toMatchObject({ status: 'approved', method: 'self', printable: true });
      await change();
      expect(await open([id])).toMatchObject({ passes: [], skipped: [{ requestId: id, studentId: 'S1', reason }] });
      expect(await mine(id)).toMatchObject({ status: 'approved', printable: false });
    });
    it('is for the adviser of the class, in an open year', async () => {
      const id = await selfFiled('S1');
      await approve([id]);
      await expect(open([id], 'adv2')).rejects.toMatchObject({ code: 'permission-denied' });
      await db().doc('school_accounts/adv').update({ assignments: [] });
      await expect(open([id])).rejects.toMatchObject({ code: 'permission-denied' });
    });
    it('accepts 1–40 requests and needs the principal', async () => {
      const id = await selfFiled('S1');
      await approve([id]);
      for (const ids of [[], undefined, ['a/b'], Array.from({ length: 41 }, (_, i) => `R${i}`)]) await expect(open(ids)).rejects.toMatchObject({ code: 'invalid-argument' });
      await db().doc('settings/app').update({ principalName: '' });
      await expect(open([id])).rejects.toMatchObject({ code: 'failed-precondition' });
    });
    it('has its own hourly limit', async () => {
      const id = await selfFiled('S1');
      await approve([id]);
      await db().doc('rate_limits/adv').set({ tempPassOpen: { windowStartMs: NOW.getTime(), count: LIMITS.tempPassOpen.max } }, { merge: true });
      await expect(open([id])).rejects.toMatchObject({ code: 'resource-exhausted' });
    });
  });

  describe('the adviser’s list', () => {
    it('always includes printable requests, offers one per learner and never a code', async () => {
      const old = await selfFiled('S1');
      await approve([old]);
      await db().doc(`temp_pass_requests/${old}`).update({ createdAt: Timestamp.fromMillis(Date.UTC(2026, 5, 1)) });
      const batch = db().batch();
      for (let i = 0; i < 55; i++) batch.set(db().doc(`temp_pass_requests/H${i}`), { studentId: 'S3', sectionId: 'SEC1', status: 'withdrawn', requestedByUid: 'adv',
        schoolYear: year, reason: 'new', createdAt: Timestamp.fromMillis(Date.UTC(2026, 9, 1) + i * 1000) });
      await batch.commit();
      const result = await getTempPassRequests(school('adv'), { sectionId: 'SEC1' });
      expect(result.requests).toHaveLength(50);
      expect(result.requests.find((r) => r.id === old)).toMatchObject({ printable: true });
      expect(JSON.stringify(result)).not.toContain('BNHS-TP-');
      const again = await selfFiled('S1', 'damaged');
      await approve([again]);
      expect(await mine(again)).toMatchObject({ printable: true });
      // Only the newest is offered; the older one is now ordinary history and may fall off the list.
      expect((await mine(old))?.printable).not.toBe(true);
    });
    it('lets an approved learner be requested again, and not as New', async () => {
      const id = await selfFiled('S1');
      await approve([id]);
      const { learners } = await getTempPassRequests(school('adv'), { sectionId: 'SEC1' });
      expect(learners.find((l) => l.studentId === 'S1')).toMatchObject({ hasActivePass: true, blocker: null });
      expect((await ask([item('S1', 'new')], 'adv', { method: 'self' })).skipped).toEqual([{ studentId: 'S1', reason: 'reason' }]);
    });
  });
});

```

(d) In `describe('callable wrappers', ...)`, add:

```js
  it('let a coordinator approve and the adviser open the pass', async () => {
    await db().doc('settings/app').update({ principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' });
    const { created } = await requestTempPassesFn.run(call('adv', advisers.adv.email, { sectionId: 'SEC1', items: [item('S1')], method: 'self' }));
    const requestIds = [created[0].requestId];
    await expect(approveTempPassRequestsFn.run(staffCall('logistic', { requestIds }))).rejects.toMatchObject({ code: 'permission-denied' });
    expect((await approveTempPassRequestsFn.run(staffCall('glc7', { requestIds }))).approved).toHaveLength(1);
    expect((await getApprovedTempPassesFn.run(call('adv', advisers.adv.email, { sectionId: 'SEC1', requestIds }))).passes).toHaveLength(1);
  });
```

- [ ] **Step 4: Run them and see them fail**

```bash
node scripts/syncShared.mjs
firebase emulators:exec --only firestore,auth --project demo-bnhs "cd functions && npx vitest run test/emulator/tempPassRequests.test.js"
```

Expected: FAIL at import (`approveTempPassRequests` is not exported).

- [ ] **Step 5: Implement**

`functions/src/callable.js`, in `LIMITS` after `tempPassRequest`:

```js
  // An adviser opening approved passes to save or print them: one call per batch (up to 40 learners).
  tempPassOpen: { windowMs: 60 * 60 * 1000, max: 60 },
```

`functions/src/handlers/tempPassRequests.js`:

(a) Imports: add `canApprovePasses` to the `shared/tempPass.js` import; add `PASS_PRINT_METHODS`, `approvedNotice`, `isSelfPrint` to the `shared/tempPassRequests.js` import; add

```js
import { passSectionLine } from '../../shared/tempPassCard.js';
import { fullName as cardName } from '../../shared/sf2/names.js';
```

(b) Constants: `LIST_STATUSES` becomes `['pending', 'approved', 'printed', 'declined']`, its error text `'Choose waiting, approved, printed or declined requests.'`, and add after `DENIED`:

```js
const APPROVE_DENIED = 'Only an administrator or the grade level coordinator can decide a pass the adviser will print.';
const NO_PRINCIPAL = "The principal's name and title are not set. Ask an administrator to add them in SIMS Settings.";
```

(c) After `preparedIn`:

```js
// Why an adviser cannot print a request's pass now, or null while they can. Nothing is stored when a pass
// ends: an official card, a revoked or replaced code, or a move to another class shows here at once.
function printBlocker({ request, student, enrollment, pass, sectionId, schoolYear }) {
  if (!isSelfPrint(request) || request.status !== 'approved') return 'not-approved';
  return passRequestBlocker({ student, enrollment, sectionId, schoolYear, pendingRequest: false })
    || (isPrepared(request, pass, student, schoolYear) ? null : 'replaced');
}

// Both are printed on every card.
async function requirePrincipal(db) {
  const settings = (await db.doc('settings/app').get()).data();
  const principalName = String(settings?.principalName ?? '').trim();
  const principalTitle = String(settings?.principalTitle ?? '').trim();
  if (!principalName || !principalTitle) fail('failed-precondition', NO_PRINCIPAL);
  return { principalName, principalTitle };
}
```

(d) `requestTempPasses`: after the note is cleaned,

```js
  // An older Parent App sends no choice: the office prints, as before.
  const method = input.method === undefined ? 'office' : input.method;
  if (!PASS_PRINT_METHODS.includes(method)) fail('invalid-argument', 'Choose who prints these passes.');
```

and add `method,` after `reason, note,` in the `tx.set(ref, { ... })` document.

(e) `getTempPassRequests`: replace the block from `// Every waiting request is returned, however old` up to and including `const latest = ...` with:

```js
  // The newest printable request of each learner. Anyone not enrolled here has no record below, so is not printable.
  const recordOf = new Map(ids.map((id, i) => [id, { student: students[i], enrollment: rows[i], pass: passes[i] }]));
  const printable = new Set();
  const offered = new Set();
  for (const d of newest) {
    const request = d.data();
    if (offered.has(request.studentId) || printBlocker({ request, ...recordOf.get(request.studentId), sectionId: input.sectionId, schoolYear })) continue;
    offered.add(request.studentId);
    printable.add(d.id);
  }
  // Every waiting or printable request is returned, however old, so it can still be withdrawn or printed; the
  // newest of the others fill the list up to ADVISER_LIST rows. The order stays newest first.
  const isKept = (d) => d.data().status === 'pending' || printable.has(d.id);
  const history = new Set(newest.filter((d) => !isKept(d)).slice(0, Math.max(0, ADVISER_LIST - newest.filter(isKept).length)));
  const latest = newest.filter((d) => isKept(d) || history.has(d));
```

and in the returned row add `method: isSelfPrint(r) ? 'self' : 'office', printable: printable.has(d.id),`.

(f) `listTempPassRequests` rows: add `method: isSelfPrint(r) ? 'self' : 'office',`.

(g) `fulfilTempPassRequests`: directly after the `not-pending` check, `if (isSelfPrint(request)) return { studentId, skip: 'adviser-prints' };`.

(h) `markTempPassRequestsPrinted`: add `|| isSelfPrint(request)` to the condition that checks `status !== 'pending'`.

(i) `declineTempPassRequest`: directly after the "already handled" check, `if (isSelfPrint(request) && !canApprovePasses(profile)) fail('permission-denied', APPROVE_DENIED);`.

(j) Add after `declineTempPassRequest`:

```js
// ---- Passes the adviser prints (spec 2026-12-10). ----

// Approving issues the pass: a Lost request replaces the code, so the old card stops working now.
export async function approveTempPassRequests(deps, input) {
  const { db, uid, email, profile } = deps;
  if (!canApprovePasses(profile)) fail('permission-denied', APPROVE_DENIED);
  const ids = requestIds(input);
  await enforceRateLimit(db, uid, 'tempPass', LIMITS.tempPass, clock(deps).getTime());
  const { schoolYear, ended } = await currentYear(db);
  if (ended) fail('failed-precondition', `The ${schoolYear} school year has ended.`);
  await requirePrincipal(db);
  const grades = passGrades(profile);
  const approved = []; const skipped = [];
  for (const requestId of ids) {
    const result = await db.runTransaction(async (tx) => {
      const ref = requestsOf(db).doc(requestId);
      const request = (await tx.get(ref)).data();
      const studentId = request?.studentId || '';
      if (!request) return { studentId: '', skip: 'not-found' };
      // Scope first: another grade's request reveals neither its learner nor its school year.
      if (!canPrintGrade(profile, request.gradeLevel)) return { studentId: '', skip: 'out-of-scope' };
      if (request.schoolYear !== schoolYear || !identifier(studentId)) return { studentId, skip: 'not-found' };
      if (request.status !== 'pending') return { studentId, skip: 'not-pending' };
      if (!isSelfPrint(request)) return { studentId, skip: 'office-prints' };
      const [student, enrollment] = await Promise.all([
        tx.get(db.doc(`students/${studentId}`)), tx.get(db.doc(`enrollments/${studentId}_${schoolYear}`)),
      ]);
      // The adviser could not print for a learner who left the class, so no pass is issued for one.
      const blocker = passRequestBlocker({ student: student.data(), enrollment: enrollment.data(), sectionId: request.sectionId, schoolYear, pendingRequest: false });
      if (blocker) return { studentId, skip: blocker };
      // Reads end inside issueInTransaction; only writes follow.
      const outcome = await issueInTransaction(db, tx, { studentId, schoolYear, grades, email, newCode: request.reason === 'lost' });
      if (!outcome.code) return { studentId, skip: outcome.skip };
      tx.update(ref, { status: 'approved', passCode: outcome.code, decidedBy: email, decidedAt: FieldValue.serverTimestamp() });
      notify(db, tx, request, requestId, 'approved', approvedNotice({ name: request.displayName || '' }));
      audit(db, tx, email, 'tempPassRequest.approved', requestId, { studentId, sectionId: request.sectionId, gradeLevel: request.gradeLevel });
      return { studentId };
    });
    // The code stays on the server: only the adviser who asked can open it.
    if (result.skip) skipped.push({ requestId, studentId: result.studentId, reason: result.skip });
    else approved.push({ requestId, studentId: result.studentId });
  }
  return { approved, skipped };
}

// What the cards need, for the adviser who filed the requests. Every condition is checked again on each call.
export async function getApprovedTempPasses(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.sectionId)) fail('invalid-argument', 'Choose a class.');
  const ids = Array.isArray(input.requestIds) ? [...new Set(input.requestIds)] : [];
  if (!ids.length || ids.length > MAX_PENDING_PASS_REQUESTS || !ids.every(identifier)) fail('invalid-argument', 'Choose 1–40 passes.');
  const actor = await loadSchoolActor(deps);
  requireAdviser(actor, input.sectionId);
  const { schoolYear } = actor;
  await enforceRateLimit(db, uid, 'tempPassOpen', LIMITS.tempPassOpen, clock(deps).getTime());
  const [section, principal, found] = await Promise.all([
    currentSection(db, input.sectionId, schoolYear), requirePrincipal(db), readAll(db, ids.map((id) => requestsOf(db).doc(id))),
  ]);
  // Anyone else's request is reported exactly like a missing one.
  const own = found.map((r) => (r?.requestedByUid === uid && r.sectionId === section.id && r.schoolYear === schoolYear && identifier(r.studentId) ? r : null));
  const records = (path) => Promise.all(own.map(async (r) => (r ? (await db.doc(path(r.studentId)).get()).data() : undefined)));
  const [students, enrollments, issued] = await Promise.all([
    records((id) => `students/${id}`), records((id) => `enrollments/${id}_${schoolYear}`), records((id) => `temp_passes/${id}`),
  ]);
  const passes = []; const skipped = [];
  const batch = db.batch();
  ids.forEach((requestId, i) => {
    const request = own[i];
    if (!request) { skipped.push({ requestId, studentId: '', reason: 'not-found' }); return; }
    const { studentId } = request;
    const student = students[i];
    const reason = printBlocker({ request, student, enrollment: enrollments[i], pass: issued[i], sectionId: section.id, schoolYear });
    if (reason) { skipped.push({ requestId, studentId, reason }); return; }
    passes.push({ requestId, studentId, name: cardName(student), sectionLine: passSectionLine(section), lrn: student.lrn, code: issued[i].code, hasPhoto: !!student.photo?.path });
    batch.set(db.collection('audit_log').doc(), auditRow(actor.email, 'tempPassRequest.opened', requestId, { studentId, sectionId: section.id, gradeLevel: section.gradeLevel }));
  });
  // The record is written before any code leaves the server.
  if (passes.length) await batch.commit();
  return { passes, skipped, ...principal };
}
```

`functions/index.js`: add both handlers to the import from `tempPassRequests.js` and, after `declineTempPassRequestFn`:

```js
// Passes the adviser prints (spec 2026-12-10): administrators and grade level coordinators approve.
export const approveTempPassRequestsFn = staffCall(approveTempPassRequests, { timeoutSeconds: 120 });
export const getApprovedTempPassesFn = schoolCall(getApprovedTempPasses);
```

- [ ] **Step 6: Run the tests and see them pass**

```bash
node scripts/syncShared.mjs
firebase emulators:exec --only firestore,auth --project demo-bnhs "cd functions && npx vitest run test/emulator/tempPassRequests.test.js"
npm --prefix functions test
npx vitest run shared
```

Expected: PASS. If `S1`'s seeded section name or LRN differs from the assertions, read `functions/test/emulator/helpers.js` and correct the test values, not the handler.

- [ ] **Step 7: Commit**

```bash
git add shared/tempPass.js shared/tempPass.test.js shared/tempPassRequests.js shared/tempPassRequests.test.js functions/src/callable.js functions/src/handlers/tempPassRequests.js functions/index.js functions/test/emulator/tempPassRequests.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(functions): approve temporary passes that advisers print

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(`functions/shared/` is generated by `syncShared.mjs` and ignored; do not add it.)

---

### Task 3: Approving in SIMS

**Files:**
- Modify: `src/data/tempPasses.js`, `src/lib/tempPass.js` (`SKIP_REASONS`) and their tests
- Create: `src/pages/idCards/ApprovePasses.jsx`, `src/pages/idCards/ApprovePasses.test.js`
- Modify: `src/pages/idCards/PassRequestsTab.jsx`, `src/pages/idCards/TempPassesTab.jsx` and their tests

**Interfaces:**
- Consumes: `approveTempPassRequestsFn`, `canApprovePasses`, `isSelfPrint` (Task 2); list rows carry `method`.
- Produces: `approveTempPassRequests(requestIds): Promise<{ approved, skipped }>`; `approveSelected(selected, nameOf, approve?): Promise<{ message, notApproved: [{ id, text }] }>`; default export `ApprovePasses({ selected, total, allSelected, disabled, canApprove, nameOf, onToggleAll, onDone })`.

- [ ] **Step 1: Write the failing tests**

`src/data/tempPasses.test.js`: import `approveTempPassRequests` and add:

```js
  it('approves requests with the long timeout', async () => {
    await expect(approveTempPassRequests(['r1'])).resolves.toEqual({ from: 'approveTempPassRequestsFn' });
    expect(sent).toEqual([['approveTempPassRequestsFn', { requestIds: ['r1'] }, { timeout: 125000 }]]);
  });
```

`src/lib/tempPass.test.js`, in the `skipReasonText` describe block:

```js
  it('explains approval skips', () => {
    expect(skipReasonText('not-in-class')).toBe('no longer enrolled in the requested class');
    expect(skipReasonText('adviser-prints')).toBe('the adviser prints this one; approve it in Requests');
    expect(skipReasonText('office-prints')).toBe('the office prints this one');
  });
```

Create `src/pages/idCards/ApprovePasses.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ approveTempPassRequests: vi.fn() }));

import ApprovePasses, { approveSelected } from './ApprovePasses.jsx';

const h = React.createElement;
const r = (id, over = {}) => ({ id, studentId: `s${id}`, reason: 'new', method: 'self', ...over });
const nameOf = (x) => `NAME ${x.id}`;
const render = (over = {}) => renderToStaticMarkup(h(ApprovePasses, { selected: [], total: 2, allSelected: false, disabled: false, canApprove: true, nameOf, onToggleAll() {}, onDone() {}, ...over }));
const button = (html) => html.match(/<button[^>]*>Approve \(\d+\)<\/button>/)[0];

describe('approve controls', () => {
  it('counts the ticked requests and waits for one', () => {
    expect(button(render())).toContain('disabled=""');
    const ticked = button(render({ selected: [r('1'), r('2')] }));
    expect(ticked).toContain('>Approve (2)<');
    expect(ticked).not.toContain('disabled=""');
  });
  it('is held while the principal is missing or the tab is busy', () => {
    expect(button(render({ selected: [r('1')], canApprove: false }))).toContain('disabled=""');
    expect(button(render({ selected: [r('1')], disabled: true }))).toContain('disabled=""');
  });
  it('offers Select all only when something can be approved', () => {
    expect(render()).toContain('>Select all to approve<');
    expect(render({ allSelected: true })).toContain('>Clear approval selection<');
    expect(render({ total: 0 })).toMatch(/disabled=""[^>]*>Select all to approve</);
  });
});

describe('approveSelected', () => {
  it('sends the ticked requests and says how many advisers can print', async () => {
    const approve = vi.fn(async () => ({ approved: [{ requestId: '1' }, { requestId: '2' }], skipped: [] }));
    expect(await approveSelected([r('1'), r('2')], nameOf, approve)).toEqual({ message: '2 passes approved. Their advisers were notified.', notApproved: [] });
    expect(approve).toHaveBeenCalledWith(['1', '2']);
  });
  it('names every learner that was not approved, with the reason', async () => {
    const approve = async () => ({ approved: [{ requestId: '1' }], skipped: [{ requestId: '2', studentId: '', reason: 'official-printed' }] });
    expect(await approveSelected([r('1'), r('2')], nameOf, approve)).toEqual({ message: '1 pass approved. The adviser was notified.',
      notApproved: [{ id: '2', text: 'Not approved: NAME 2 — official ID already issued' }] });
  });
  it('gives no success message when nothing was approved', async () => {
    const approve = async () => ({ approved: [], skipped: [{ requestId: '1', studentId: 's1', reason: 'not-pending' }] });
    expect((await approveSelected([r('1')], nameOf, approve)).message).toBe('');
  });
});
```

`src/pages/idCards/PassRequestsTab.test.js`: add `approveTempPassRequests: vi.fn()` to the mocked `../../data/tempPasses.js`, and append:

```js
describe('requests the adviser will print', () => {
  const self = (id, studentId, over = {}) => request(id, studentId, { method: 'self', ...over });
  const pendingOf = (rows) => ({ pending: { requests: rows, truncated: false, loading: false, error: null, reload: () => {} } });
  const rows = [self('r1', 's1'), request('r2', 's2', { method: 'office' }), self('r3', 's3', { blocker: 'official-printed' })];

  it.each([[{ role: 'admin' }], [{ role: 'glc', gradeLevel: 8 }]])('lets %o approve or decline them', (me) => {
    const html = render(me, pendingOf(rows));
    const abad = row(html, 'ABAD, ANA');
    expect(abad).toContain('>Adviser will print<');
    expect(abad).toContain('aria-label="Approve ABAD, ANA"');
    expect(abad).not.toContain('aria-label="Select ABAD, ANA"');
    expect(abad).toContain('>Decline<');
    expect(row(html, 'BAUTISTA, ANA')).toContain('aria-label="Select BAUTISTA, ANA"');
    expect(row(html, 'BAUTISTA, ANA')).not.toContain('Adviser will print');
    expect(row(html, 'CRUZ, ANA')).toMatch(/<input[^>]*aria-label="Approve CRUZ, ANA"[^>]*disabled=""/);
    expect(html).toContain('>Approve (0)<');
    expect(html).toContain('>Prepare passes (0)<');
  });
  it('shows them to a logistic operator without any control', () => {
    const html = render({ role: 'logistic' }, pendingOf(rows));
    const abad = row(html, 'ABAD, ANA');
    expect(abad).toContain('>Adviser will print<');
    expect(abad).toContain('Needs approval');
    expect(abad).not.toContain('<input');
    expect(abad).not.toContain('<button');
    expect(html).not.toContain('>Approve (');
    expect(row(html, 'BAUTISTA, ANA')).toContain('>Decline<');
  });
  it('has an Approved filter', () => {
    const html = render({ role: 'admin' });
    expect([...html.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Waiting', 'Approved', 'Printed', 'Declined']);
  });
});
```

`src/pages/idCards/TempPassesTab.test.js`, in `describe('temporary passes tab', ...)`:

```js
  it('leaves a learner whose adviser will print to the approval', () => {
    const pending = { requests: [{ id: 'r3', studentId: 's3', status: 'pending', method: 'self', blocker: null, prepared: false }], truncated: false, loading: false, error: null };
    const html = render({ role: 'admin' }, { pending });
    expect(html).toMatch(/CRUZ, ANA<\/td>(?:(?!<\/tr>)[\s\S])*>Waiting for approval</);
    expect(html).not.toContain('>Requested<');
    expect(html).toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
    expect(render({ role: 'admin' })).not.toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
  });
```

Run: `npx vitest run src/data/tempPasses.test.js src/lib/tempPass.test.js src/pages/idCards`
Expected: FAIL.

- [ ] **Step 2: Data and texts**

`src/data/tempPasses.js`: change the `listTempPassRequests` comment to name the four statuses (`'approved'` is newest first), and append:

```js
// { approved: [{ requestId, studentId }], skipped: [{ requestId, studentId, reason }] }; at most 200 a call.
// Administrators and grade level coordinators; the adviser then prints. A Lost request's old code stops now.
export const approveTempPassRequests = (requestIds) => call('approveTempPassRequestsFn', { requestIds }, { timeout: 125000 });
```

`src/lib/tempPass.js`, in `SKIP_REASONS`:

```js
  'not-in-class': 'no longer enrolled in the requested class',
  'adviser-prints': 'the adviser prints this one; approve it in Requests',
  'office-prints': 'the office prints this one',
```

- [ ] **Step 3: Create the approve controls**

Create `src/pages/idCards/ApprovePasses.jsx`:

```jsx
import { useRef, useState } from 'react';
import { Btn, Confirm } from '../../components/ui.jsx';
import { approveTempPassRequests } from '../../data/tempPasses.js';
import { skipReasonText } from '../../lib/tempPass.js';

// Names are taken before the call, because the list reloads afterwards.
export async function approveSelected(selected, nameOf, approve = approveTempPassRequests) {
  const names = new Map(selected.map((r) => [r.id, nameOf(r)]));
  const { approved, skipped } = await approve(selected.map((r) => r.id));
  const n = approved.length;
  return {
    message: n === 0 ? '' : n === 1 ? '1 pass approved. The adviser was notified.' : `${n} passes approved. Their advisers were notified.`,
    notApproved: skipped.map(({ requestId, reason }) => ({ id: requestId, text: `Not approved: ${names.get(requestId) ?? 'A learner'} — ${skipReasonText(reason)}` })),
  };
}

const serverMessage = (error) => (error?.code === 'functions/failed-precondition' || error?.code === 'functions/permission-denied' ? error.message : '')
  || 'The passes could not be approved. Please try again.';

// Approves waiting requests that advisers will print themselves (spec 2026-12-10). Kept apart from the
// office's Prepare and Print, with its own selection, so one click never does both.
export default function ApprovePasses({ selected, total, allSelected, disabled, canApprove, nameOf, onToggleAll, onDone }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const lost = selected.filter((r) => r.reason === 'lost').length;
  const run = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setResult(null); setError('');
    try { setResult(await approveSelected(selected, nameOf)); }
    catch (failure) { setError(serverMessage(failure)); }
    finally { lock.current = false; setBusy(false); onDone(); }
  };
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 13 }}>Passes advisers will print:</span>
        <Btn variant="ghost" disabled={disabled || busy || total === 0} onClick={onToggleAll}>{allSelected ? 'Clear approval selection' : 'Select all to approve'}</Btn>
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
}
```

- [ ] **Step 4: Wire the Requests tab**

In `src/pages/idCards/PassRequestsTab.jsx`:

- Imports: `import { canApprovePasses } from '../../../shared/tempPass.js';`, add `isSelfPrint` to the `shared/tempPassRequests.js` import, `import ApprovePasses from './ApprovePasses.jsx';`. Update the file's top comment: advisers' own printing is approved by administrators and grade level coordinators.
- `FILTERS` becomes `[['pending', 'Waiting'], ['approved', 'Approved'], ['printed', 'Printed'], ['declined', 'Declined']]`; `EMPTY` gains `approved: ['No approved requests', 'Passes approved for advisers to print this school year appear here.']`.
- `const approver = canApprovePasses(me);` after `admin`.
- `tickable` becomes `(r) => !isSelfPrint(r) && !r.blocker && targetOf.has(r.id)`.
- After `allSelected`:

```js
  // Approving has its own selection: these passes are printed by the adviser, never here.
  const approvable = useMemo(() => (approver ? waiting.filter((r) => isSelfPrint(r) && !r.blocker) : []), [approver, waiting]);
  const [toApprove, setToApprove] = useState(() => new Set());
  const approving = useMemo(() => approvable.filter((r) => toApprove.has(r.id)), [approvable, toApprove]);
  const allApproving = approvable.length > 0 && approving.length === approvable.length;
```

- Make the toggle reusable: `const flip = (set) => (id) => set((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });`, then `const toggle = flip(setPicked);` and `const toggleApprove = flip(setToApprove);`.
- Directly before the `list?.truncated` line inside the controls card:

```jsx
          {isWaiting && approver && (
            <ApprovePasses selected={approving} total={approvable.length} allSelected={allApproving} disabled={preparing} canApprove={canPrepare}
              nameOf={nameOfRequest} onToggleAll={() => setToApprove(allApproving ? new Set() : new Set(approvable.map((r) => r.id)))}
              onDone={() => onRequestsChanged?.()} />
          )}
```

- In the row: `const self = isSelfPrint(r);` and `missing` becomes `isWaiting && !self && !suggest && !targetOf.has(r.id)`. The first cell's content becomes:

```jsx
                        {!self ? (
                          <input type="checkbox" aria-label={`Select ${name}`} checked={selected.includes(r.id)}
                            disabled={!tickable(r) || preparing} onChange={() => toggle(r.id)} />
                        ) : approver && (
                          <input type="checkbox" aria-label={`Approve ${name}`} checked={approving.includes(r)}
                            disabled={!approvable.includes(r) || preparing} onChange={() => toggleApprove(r.id)} />
                        )}
```

- The badge block's condition gains `self ||`, and its first children are:

```jsx
                            {self && <Badge tone="accent">Adviser will print</Badge>}
                            {self && isWaiting && !approver && <span style={{ color: T.inkMuted }}>Needs approval</span>}
```

- Decline shows when `(!self || approver) && (!r.prepared || r.blocker)`.

- [ ] **Step 5: Wire the Temporary passes tab**

In `src/pages/idCards/TempPassesTab.jsx`: import `isSelfPrint`; move the `requestOf` memo above `printableIds`; add

```js
  // The adviser prints these once approved in Requests; printing one here would bypass that.
  const awaitsApproval = (id) => isSelfPrint(requestOf.get(id));
```

`printableIds` becomes `rows.filter((r) => r.status.printable && !isSelfPrint(requestOf.get(r.student.id)))...` with `requestOf` in its dependencies; the checkbox is also disabled when `awaitsApproval(student.id)`; the badge becomes `{requestOf.has(student.id) && <Badge tone="accent">{awaitsApproval(student.id) ? 'Waiting for approval' : 'Requested'}</Badge>}`.

- [ ] **Step 6: Run and commit**

Run: `npm test`
Expected: PASS.

```bash
git add src/data/tempPasses.js src/data/tempPasses.test.js src/lib/tempPass.js src/lib/tempPass.test.js src/pages/idCards/ApprovePasses.jsx src/pages/idCards/ApprovePasses.test.js src/pages/idCards/PassRequestsTab.jsx src/pages/idCards/PassRequestsTab.test.js src/pages/idCards/TempPassesTab.jsx src/pages/idCards/TempPassesTab.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): approve temporary passes that advisers print

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Pages and PDF in the Parent App

**Files:**
- Create: `parent/src/assets/bnhs_logo.png` (copy of `src/assets/bnhs_logo.png`)
- Create: `parent/src/lib/passCanvas.js`, `parent/src/lib/jpegPdf.js`, `parent/src/lib/passPages.js`, each with a `.test.js`
- Modify: `parent/src/strings.js`

**Interfaces:**
- Consumes: `shared/tempPassCard.js` (Task 1); `getApprovedTempPassesFn` (Task 2); existing `getStudentPhotoFn`, `createLimiter`, `photoDataUrl` (`parent/src/lib/studentPhoto.js`), `blockerText` (`parent/src/lib/passRequests.js`).
- Produces:
  - `PAGE_PX = { width: 2480, height: 3508 }`, `textPlan(measure, shape)`, `drawCard(ctx, pass, images)`, `drawPage(ctx, cards)` where a card is `{ pass, images: { logo, photo, qr } }`
  - `jpegPdf([{ bytes: Uint8Array, width, height }]): Uint8Array`
  - `passPdfName(classLabel, now?): string`
  - `makePassPages({ sectionId, classLabel, requests }, deps?): Promise<{ pages: [{ url }], pdf: File|null, leftOut: [{ requestId, name, text }] } | undefined>`; `requests` items need `id` and `displayName`; `undefined` when `deps.isCurrent()` turned false
  - `releasePages(pages)`

- [ ] **Step 1: Copy the logo and add the strings**

```bash
cp src/assets/bnhs_logo.png parent/src/assets/bnhs_logo.png
```

In `parent/src/strings.js`, after `passRequestClosed`:

```js
  passLeftPhoto: 'The photo could not be loaded. Try again.',
  passLeftEnded: 'This pass can no longer be printed',
  passPagesFailed: 'The pages could not be made. Check your connection and try again.',
```

- [ ] **Step 2: Write the failing canvas tests**

Create `parent/src/lib/passCanvas.test.js`:

```js
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARD, CARD_MM, SLOTS_MM } from '../../../shared/tempPassCard.js';
import { PAGE_PX, drawCard, drawPage, textPlan } from './passCanvas.js';

globalThis.Path2D ??= class { constructor(d) { this.d = d; } }; // Node has none

const pass = { name: 'CRUZ, ANA B.', sectionLine: 'GRADE 7 – RIZAL', lrn: '100000000001', principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV', hasPhoto: true };
const picture = (name, width = 600, height = 600) => ({ name, width, height });
const images = { logo: picture('logo'), photo: picture('photo', 800, 600), qr: picture('qr', 420, 420) };
// Records every call; text is 10 units wide per character.
function fakeContext() {
  const calls = [];
  const ctx = new Proxy({ calls }, {
    get: (target, key) => (key in target ? target[key] : key === 'measureText' ? (text) => ({ width: text.length * 10 }) : (...args) => { calls.push([key, ...args]); }),
    set: (target, key, value) => { calls.push(['set', key, value]); return true; },
  });
  return { ctx, calls, of: (name) => calls.filter(([key]) => key === name) };
}

describe('textPlan', () => {
  const measure = (text) => text.length * 10;
  it('leaves a fitting text alone and starts centred text half its width back', () => {
    expect(textPlan(measure, { text: 'ABCD', maxWidth: 100 })).toEqual({ glyphs: [{ text: 'ABCD', dx: 0 }], scale: 1, start: 0 });
    expect(textPlan(measure, { text: 'ABCD', anchor: 'middle' }).start).toBe(-20);
  });
  it('squeezes only a text that runs wider than its box', () => {
    expect(textPlan(measure, { text: 'ABCD', maxWidth: 20, anchor: 'middle' })).toMatchObject({ scale: 0.5, start: -10 });
  });
  it('gives a pinned text exactly its width', () => {
    expect(textPlan(measure, { text: 'ABCD', maxWidth: 80, pinned: true }).scale).toBe(2);
  });
  it('spaces letters one by one', () => {
    expect(textPlan(measure, { text: 'AB', letterSpacing: 5 }).glyphs).toEqual([{ text: 'A', dx: 0 }, { text: 'B', dx: 15 }]);
  });
  it('handles an empty text', () => {
    expect(textPlan(measure, { text: '', maxWidth: 20, pinned: true })).toEqual({ glyphs: [{ text: '', dx: 0 }], scale: 1, start: 0 });
  });
});

describe('drawCard', () => {
  it('draws the logo, the photo cropped to a square, and the QR', () => {
    const { ctx, of } = fakeContext();
    drawCard(ctx, pass, images);
    expect(of('drawImage').map(([, img]) => img.name)).toEqual(['logo', 'photo', 'qr']);
    const [, photo, ...box] = of('drawImage')[1];
    expect(photo).toBe(images.photo);
    expect(box.map((n) => Math.round(n * 1000) / 1000)).toEqual([100, 0, 600, 600, 209, 190, 177, 177]);
  });
  it('draws a dashed frame and no photo when there is none', () => {
    const { ctx, of } = fakeContext();
    drawCard(ctx, { ...pass, hasPhoto: false }, { ...images, photo: null });
    expect(of('drawImage').map(([, img]) => img.name)).toEqual(['logo', 'qr']);
    expect(of('setLineDash')).toContainEqual(['setLineDash', [8, 6]]);
    expect(of('fillText').map(([, text]) => text)).toContain('Attach 1×1 photo');
  });
});

describe('drawPage', () => {
  it('is A4 at 300 dpi', () => { expect(PAGE_PX).toEqual({ width: 2480, height: 3508 }); });
  it('paints the page white, then places each card at its slot and leaves the rest blank', () => {
    const { ctx, calls, of } = fakeContext();
    drawPage(ctx, [{ pass, images }, { pass, images }, { pass, images }]);
    expect(calls.slice(0, 2)).toEqual([['set', 'fillStyle', '#ffffff'], ['fillRect', 0, 0, PAGE_PX.width, PAGE_PX.height]]);
    const mm = 300 / 25.4;
    const scale = (CARD_MM.width * mm) / CARD.width;
    expect(of('setTransform').filter(([, a]) => a !== 1)).toEqual(SLOTS_MM.slice(0, 3).map(({ x, y }) => ['setTransform', scale, 0, 0, scale, x * mm, y * mm]));
    expect(of('drawImage').filter(([, img]) => img.name === 'qr')).toHaveLength(3);
  });
});

it('uses the same logo file as SIMS', () => {
  const file = (path) => readFileSync(new URL(path, import.meta.url));
  expect(file('../assets/bnhs_logo.png').equals(file('../../../src/assets/bnhs_logo.png'))).toBe(true);
});
```

Run: `npm --prefix parent test -- src/lib/passCanvas.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Draw on a canvas**

Create `parent/src/lib/passCanvas.js`:

```js
// Temporary passes drawn on a canvas from the shared card definition (spec 2026-12-10), so an adviser's
// printout matches the office's. A page is A4 at 300 dpi with up to four cards.
import { CARD, CARD_MM, PAGE_MM, SLOTS_MM, passCardShapes } from '../../../shared/tempPassCard.js';

const PX_PER_MM = 300 / 25.4;
export const PAGE_PX = { width: Math.round(PAGE_MM.width * PX_PER_MM), height: Math.round(PAGE_MM.height * PX_PER_MM) };
const CARD_SCALE = (CARD_MM.width * PX_PER_MM) / CARD.width;
const FONT = 'Arial, Helvetica, sans-serif';

// Where each piece of a text goes, following SVG: letter spacing after every character, and textLength for
// a text that is pinned or wider than its box. Letters are placed one by one because canvas letter spacing
// is missing in older phone browsers.
export function textPlan(measure, { text, anchor, letterSpacing = 0, maxWidth, pinned }) {
  let width = 0;
  const glyphs = (letterSpacing ? [...text] : [text]).map((part) => {
    const glyph = { text: part, dx: width };
    width += measure(part) + letterSpacing;
    return glyph;
  });
  const scale = maxWidth && width > 0 && (pinned || width > maxWidth) ? maxWidth / width : 1;
  return { glyphs, scale, start: anchor === 'middle' && width > 0 ? -(width * scale) / 2 : 0 };
}

function drawText(ctx, shape) {
  ctx.save();
  ctx.font = `${shape.fontWeight || '400'} ${shape.fontSize}px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = shape.fill;
  const { glyphs, scale, start } = textPlan((text) => ctx.measureText(text).width, shape);
  ctx.translate(shape.x, shape.y);
  if (shape.rotate) ctx.rotate((shape.rotate * Math.PI) / 180);
  ctx.translate(start, 0);
  ctx.scale(scale, 1);
  for (const { text, dx } of glyphs) ctx.fillText(text, dx, 0);
  ctx.restore();
}

function drawRect(ctx, { x = 0, y = 0, width, height, fill, stroke, strokeWidth, dash }) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, width, height);
  if (!stroke) return;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
  ctx.setLineDash(dash || []);
  ctx.strokeRect(x, y, width, height);
  ctx.setLineDash([]);
}

// Fills the box from the middle of the picture, as SVG's "slice" does.
function drawPicture(ctx, picture, { x, y, width, height }) {
  const w = picture.naturalWidth || picture.width;
  const h = picture.naturalHeight || picture.height;
  const side = Math.min(w / width, h / height);
  ctx.drawImage(picture, (w - width * side) / 2, (h - height * side) / 2, width * side, height * side, x, y, width, height);
}

// images: { logo, photo, qr } as loaded pictures or canvases; photo only when pass.hasPhoto.
export function drawCard(ctx, pass, images) {
  for (const shape of passCardShapes(pass)) {
    if (shape.type === 'rect') drawRect(ctx, shape);
    else if (shape.type === 'path') { ctx.fillStyle = shape.fill; ctx.fill(new Path2D(shape.d)); }
    else if (shape.type === 'image') drawPicture(ctx, images[shape.image], shape);
    else drawText(ctx, shape);
  }
}

// cards: up to four { pass, images }. Spaces without a card stay white.
export function drawPage(ctx, cards) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_PX.width, PAGE_PX.height);
  cards.forEach(({ pass, images }, i) => {
    const { x, y } = SLOTS_MM[i];
    ctx.setTransform(CARD_SCALE, 0, 0, CARD_SCALE, x * PX_PER_MM, y * PX_PER_MM);
    drawCard(ctx, pass, images);
    // The cutting guide: 0.2 mm dashes just inside the card's edge, as in SIMS.
    const line = (0.2 * CARD.width) / CARD_MM.width;
    ctx.strokeStyle = '#999999';
    ctx.lineWidth = line;
    ctx.setLineDash([line * 4, line * 4]);
    ctx.strokeRect(line / 2, line / 2, CARD.width - line, CARD.height - line);
    ctx.setLineDash([]);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  });
}
```

Run the test again. Expected: PASS.

- [ ] **Step 4: Write the failing PDF test, then the writer**

Create `parent/src/lib/jpegPdf.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { jpegPdf } from './jpegPdf.js';

const page = (fill, length = 50) => ({ bytes: new Uint8Array(length).fill(fill), width: 2480, height: 3508 });
const latin1 = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

describe('jpegPdf', () => {
  it('makes one A4 page per picture, filled by it, and asks viewers not to scale', () => {
    const text = latin1(jpegPdf([page(1), page(2), page(3)]));
    expect(text.startsWith('%PDF-1.7\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('/Count 3');
    expect(text.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g)).toHaveLength(3);
    expect(text.match(/595\.28 0 0 841\.89 0 0 cm/g)).toHaveLength(3);
    expect(text).toContain('/PrintScaling /None');
  });
  it('keeps the JPEG bytes untouched, with their exact length', () => {
    const bytes = jpegPdf([page(0xd8, 77)]);
    const text = latin1(bytes);
    expect(text).toContain('/Filter /DCTDecode /Length 77 ');
    const at = text.indexOf('stream\n', text.indexOf('/DCTDecode')) + 'stream\n'.length;
    expect([...bytes.slice(at, at + 77)]).toEqual(Array(77).fill(0xd8));
    expect(text.slice(at + 77, at + 88)).toBe('\nendstream\n');
  });
  it('points the cross-reference table at every object', () => {
    const text = latin1(jpegPdf([page(1), page(2)]));
    const start = Number(text.match(/startxref\n(\d+)\n/)[1]);
    expect(text.slice(start, start + 5)).toBe('xref\n');
    const entries = [...text.slice(start).matchAll(/(\d{10}) (\d{5}) ([nf])\r\n/g)];
    expect(entries).toHaveLength(9); // the free entry, catalog, page tree, and three objects per page
    entries.slice(1).forEach(([, offset], i) => expect(text.slice(Number(offset)).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
    expect(text).toContain('/Size 9 ');
  });
});
```

Create `parent/src/lib/jpegPdf.js`:

```js
// A PDF whose A4 pages are each one JPEG (spec 2026-12-10). The pages are already drawn, so the file only
// has to wrap them: a few fixed objects, no library.
const A4 = '595.28 841.89';
const [A4_W, A4_H] = A4.split(' ');
const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));

// pages: [{ bytes, width, height }], bytes being the RGB JPEG and width × height its pixels.
export function jpegPdf(pages) {
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (part) => {
    const bytes = typeof part === 'string' ? ascii(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  // Objects are written in number order, so offsets[i] belongs to object i + 1.
  const object = (dictionary, stream) => {
    offsets.push(length);
    push(`${offsets.length} 0 obj\n<< ${dictionary} >>\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const pageId = (i) => 3 + i * 3;

  push('%PDF-1.7\n');
  push(Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a)); // marks the file as binary
  // PrintScaling None: viewers that follow it print at 100%, so a card keeps its size.
  object('/Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >>');
  object(`/Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}]`);
  pages.forEach(({ bytes, width, height }, i) => {
    const content = `q ${A4_W} 0 0 ${A4_H} 0 0 cm /Page Do Q`;
    object(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4}] /Contents ${pageId(i) + 1} 0 R /Resources << /XObject << /Page ${pageId(i) + 2} 0 R >> >>`);
    object(`/Length ${content.length}`, ascii(content));
    object(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} `, bytes);
  });
  const xref = length;
  push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f\r\n`);
  for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n\r\n`);
  push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) { file.set(part, at); at += part.length; }
  return file;
}
```

Run: `npm --prefix parent test -- src/lib/jpegPdf.test.js`
Expected: PASS.

- [ ] **Step 5: Write the failing pages test**

Create `parent/src/lib/passPages.test.js`:

```js
import { describe, expect, it, vi } from 'vitest';
import S from '../strings.js';

vi.mock('../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

import { makePassPages, passPdfName, releasePages } from './passPages.js';

const requests = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, displayName: `Learner ${i}` }));
const passFor = (id, over = {}) => ({ requestId: id, studentId: `s${id}`, name: 'CRUZ, ANA', sectionLine: 'GRADE 7 – RIZAL', lrn: '1', code: `CODE-${id}`, hasPhoto: true, ...over });
function setup(answer, over = {}) {
  const pages = [];
  const deps = {
    open: vi.fn(async ({ requestIds }) => ({ passes: requestIds.map((id) => passFor(id)), skipped: [], principalName: 'P', principalTitle: 'T', ...answer })),
    photo: vi.fn(async (studentId) => `data:${studentId}`),
    load: vi.fn(async (src) => ({ src })),
    qr: vi.fn(async (code) => ({ code })),
    render: vi.fn(async (cards) => { pages.push(cards); return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }); }),
    url: () => `blob:${pages.length}`,
    ...over,
  };
  return { deps, pages };
}
const make = (n, deps) => makePassPages({ sectionId: 'SEC1', classLabel: 'Grade 7 · Rizal', requests: requests(n) }, deps);

describe('makePassPages', () => {
  it.each([[1, [1]], [4, [4]], [5, [4, 1]], [8, [4, 4]]])('puts %i passes on pages of %j', async (n, sizes) => {
    const { deps, pages } = setup();
    const result = await make(n, deps);
    expect(pages.map((cards) => cards.length)).toEqual(sizes);
    expect(result.pages).toHaveLength(sizes.length);
    expect(result.leftOut).toEqual([]);
    expect(result.pdf.type).toBe('application/pdf');
  });
  it('asks once for the chosen passes and draws each with its own code, photo and the principal', async () => {
    const { deps, pages } = setup();
    await make(2, deps);
    expect(deps.open).toHaveBeenCalledTimes(1);
    expect(deps.open).toHaveBeenCalledWith({ sectionId: 'SEC1', requestIds: ['r0', 'r1'] });
    expect(pages[0][1].images).toMatchObject({ photo: { src: 'data:sr1' }, qr: { code: 'CODE-r1' } });
    expect(pages[0][1].pass).toMatchObject({ studentId: 'sr1', principalName: 'P', principalTitle: 'T', hasPhoto: true });
  });
  it('asks for no photo when there is none on record', async () => {
    const { deps, pages } = setup({ passes: [passFor('r0', { hasPhoto: false })] });
    await make(1, deps);
    expect(deps.photo).not.toHaveBeenCalled();
    expect(pages[0][0].images.photo).toBeNull();
  });
  it.each([
    ['is refused', async () => { throw new Error('x'); }, undefined],
    ['comes back empty', async () => '', undefined],
    ['cannot be shown', undefined, async (src) => { if (src === 'data:sr0') throw new Error('x'); return { src }; }],
  ])('leaves out and names a learner whose photo %s, and continues with the rest', async (_, photo, load) => {
    const base = setup();
    const deps = { ...base.deps, ...(photo && { photo: async (id) => (id === 'sr0' ? photo(id) : `data:${id}`) }), ...(load && { load }) };
    const result = await make(2, deps);
    expect(result.leftOut).toEqual([{ requestId: 'r0', name: 'Learner 0', text: S.passLeftPhoto }]);
    expect(base.pages.map((cards) => cards.map((c) => c.pass.requestId))).toEqual([['r1']]);
  });
  it('names the learners the server skipped and makes no file when none is left', async () => {
    const { deps } = setup({ passes: [], skipped: [{ requestId: 'r0', studentId: 's', reason: 'official-printed' }, { requestId: 'r1', studentId: 's', reason: 'replaced' }] });
    expect(await make(2, deps)).toEqual({ pages: [], pdf: null, leftOut: [
      { requestId: 'r0', name: 'Learner 0', text: S.passBlockedOfficial }, { requestId: 'r1', name: 'Learner 1', text: S.passLeftEnded }] });
  });
  it('fails as a whole when the passes cannot be fetched or a page cannot be drawn', async () => {
    await expect(make(1, setup({}, { open: async () => { throw new Error('down'); } }).deps)).rejects.toThrow('down');
    await expect(make(1, setup({}, { render: async () => { throw new Error('canvas'); } }).deps)).rejects.toThrow('canvas');
  });
  it('stops quietly once it is no longer wanted', async () => {
    const { deps, pages } = setup({}, { isCurrent: () => false });
    expect(await make(2, deps)).toBeUndefined();
    expect(pages).toEqual([]);
  });
});

it('names the file by class and date, never by learner', () => {
  expect(passPdfName('Grade 11 · Rizal (STEM)', new Date('2026-12-10T20:00:00Z'))).toBe('temporary-passes-grade-11-rizal-stem-2026-12-11.pdf');
  expect(passPdfName('', new Date('2026-12-10T00:00:00Z'))).toBe('temporary-passes-2026-12-10.pdf');
});

it('releases every page address', () => {
  const revoke = vi.fn();
  releasePages([{ url: 'a' }, { url: 'b' }], revoke);
  releasePages(undefined, revoke);
  expect(revoke.mock.calls).toEqual([['a'], ['b']]);
});
```

Run: `npm --prefix parent test -- src/lib/passPages.test.js`
Expected: FAIL (module not found).

- [ ] **Step 6: Build the pages**

Create `parent/src/lib/passPages.js`:

```js
// Approved temporary passes as printable A4 pages and one PDF (spec 2026-12-10). Everything stays in
// memory: the caller releases the pages, and only a file the adviser saves is kept.
import S from '../strings.js';
import { callable } from '../firebase.js';
import logoUrl from '../assets/bnhs_logo.png?url';
import { manilaDate } from '../../../shared/dates.js';
import { PASS_QR_OPTIONS, chunkSheets } from '../../../shared/tempPassCard.js';
import { createLimiter, photoDataUrl } from './studentPhoto.js';
import { blockerText } from './passRequests.js';
import { PAGE_PX, drawPage } from './passCanvas.js';
import { jpegPdf } from './jpegPdf.js';

const PHOTOS_AT_ONCE = 4;
const JPEG_QUALITY = 0.92;
// Reasons that mean the approval no longer holds; the rest are the same blockers as when requesting.
const ENDED = new Set(['replaced', 'not-approved', 'not-found']);
const leftOutText = (reason) => (ENDED.has(reason) ? S.passLeftEnded : blockerText(reason));

const openPasses = async (input) => (await callable('getApprovedTempPassesFn')(input)).data;
const fetchPhoto = async (studentId) => photoDataUrl((await callable('getStudentPhotoFn')({ studentId })).data?.photo);
const loadPicture = (src) => new Promise((resolve, reject) => {
  const picture = new Image();
  picture.onload = () => resolve(picture);
  picture.onerror = () => reject(new Error('A picture could not be loaded.'));
  picture.src = src;
});
async function qrPicture(code) {
  const { default: QRCode } = await import('qrcode');
  const canvas = document.createElement('canvas');
  await QRCode.toCanvas(canvas, code, PASS_QR_OPTIONS);
  return canvas;
}
// One canvas per page, emptied at once: phones allow little canvas memory.
function renderPage(cards) {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_PX.width;
  canvas.height = PAGE_PX.height;
  drawPage(canvas.getContext('2d'), cards);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0; canvas.height = 0;
      if (blob) resolve(blob); else reject(new Error('The page could not be drawn.'));
    }, 'image/jpeg', JPEG_QUALITY);
  });
}

// No learner name: the file may stay in a shared Downloads folder.
export function passPdfName(classLabel, now = new Date()) {
  const label = String(classLabel ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return ['temporary-passes', label, manilaDate(now)].filter(Boolean).join('-').concat('.pdf');
}

export const releasePages = (pages, revoke = (url) => URL.revokeObjectURL(url)) => (pages || []).forEach(({ url }) => revoke(url));

// requests: the ticked rows, [{ id, displayName }]. A learner whose photo is on record but cannot be
// loaded is left out and named, so a pass never prints without its photo by accident.
export async function makePassPages({ sectionId, classLabel, requests }, deps = {}) {
  const { open = openPasses, photo = fetchPhoto, load = loadPicture, qr = qrPicture, render = renderPage,
    url = (blob) => URL.createObjectURL(blob), isCurrent = () => true } = deps;
  const names = new Map(requests.map((r) => [r.id, r.displayName]));
  const answer = await open({ sectionId, requestIds: requests.map((r) => r.id) });
  if (!isCurrent()) return undefined;
  const leftOut = answer.skipped.map(({ requestId, reason }) => ({ requestId, name: names.get(requestId) || '', text: leftOutText(reason) }));
  if (!answer.passes.length) return { pages: [], pdf: null, leftOut };

  const { principalName, principalTitle } = answer;
  const logo = await load(logoUrl);
  const limit = createLimiter(PHOTOS_AT_ONCE);
  const cards = await Promise.all(answer.passes.map((pass) => limit(async () => {
    let picture = null;
    if (pass.hasPhoto) {
      try {
        const src = await photo(pass.studentId);
        picture = src ? await load(src) : null;
      } catch { picture = null; }
      if (!picture) return { missing: pass.requestId };
    }
    return { pass: { ...pass, principalName, principalTitle }, images: { logo, photo: picture, qr: await qr(pass.code) } };
  })));
  for (const { missing } of cards) if (missing) leftOut.push({ requestId: missing, name: names.get(missing) || '', text: S.passLeftPhoto });

  const blobs = [];
  for (const sheet of chunkSheets(cards.filter((card) => card.pass))) {
    if (!isCurrent()) return undefined;
    blobs.push(await render(sheet));
  }
  if (!isCurrent()) return undefined;
  if (!blobs.length) return { pages: [], pdf: null, leftOut };
  const files = await Promise.all(blobs.map(async (blob) => ({ ...PAGE_PX, bytes: new Uint8Array(await blob.arrayBuffer()) })));
  if (!isCurrent()) return undefined;
  return { pages: blobs.map((blob) => ({ url: url(blob) })), pdf: new File([jpegPdf(files)], passPdfName(classLabel), { type: 'application/pdf' }), leftOut };
}
```

Run: `npm --prefix parent test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add parent/src/assets/bnhs_logo.png parent/src/lib/passCanvas.js parent/src/lib/passCanvas.test.js parent/src/lib/jpegPdf.js parent/src/lib/jpegPdf.test.js parent/src/lib/passPages.js parent/src/lib/passPages.test.js parent/src/strings.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(parent): draw approved temporary passes as A4 pages and a PDF

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Asking, and Ready to print, in the Parent App

**Files:**
- Create: `parent/src/lib/printRoot.js`, `parent/src/lib/printRoot.test.js`
- Create: `parent/src/screens/school/PassPrintView.jsx`, `parent/src/screens/school/PassPrintView.test.js`
- Modify: `parent/src/screens/school/NewSlipSheet.jsx` (use `printRoot.js`)
- Modify: `parent/src/lib/passRequests.js`, `parent/src/screens/school/PassRequestSheet.jsx` and their tests
- Modify: `parent/src/strings.js`, `parent/src/screens/school/ClassTab.css`

**Interfaces:**
- Consumes: `makePassPages`, `releasePages` (Task 4); rows with `method`, `printable` (Task 2); existing `saveWithFallback` (`parent/src/lib/sf2.js`), `schoolError`.
- Produces: `startPrinting(doc, className, pageRule): () => void`; `readyPasses(requests, learners)`, `requestStatus(request): { label, chip }`, `pageCount(n)`; `PassRequestList` gains props `method`, `onMethod`; default export `PassPrintView({ sectionId, classLabel, requests, learners })`.

- [ ] **Step 1: Strings**

In `parent/src/strings.js`, next to the other `passRequest*` strings:

```js
  passMethodTitle: 'Who prints these passes?',
  passMethodSelf: "I'll print it myself",
  passMethodSelfHint: 'You can save or print the pass after an administrator or your Grade Level Coordinator approves it.',
  passMethodOffice: 'Print it at the office',
  passMethodOfficeHint: 'The office prints the pass and tells you when to pick it up.',
  passMethodMissing: 'Choose who prints these passes.',
  passRequestApproved: 'Approved',
  passRequestEnded: 'Ended',
  passReadyTab: 'Ready to print',
  passReadyEmpty: 'No approved passes to print. A pass you asked to print yourself appears here once it is approved.',
  passReadyHint: 'Print in color on A4 at 100% scale. Four passes fit on a page.',
  passReadySelectAll: 'Select all',
  passReadyClear: 'Clear selection',
  passReadyPagesOne: '{n} pass on 1 page',
  passReadyPagesMany: '{n} passes on {pages} pages',
  passReadyPagesSingle: '{n} passes on 1 page',
  passReadyMax: 'You can make up to {n} passes at a time.',
  passPagesMake: 'Make pages',
  passPagesMaking: 'Making pages…',
  passPagesDone: 'Your pages are ready.',
  passPagesSave: 'Save PDF',
  passPagesSaved: 'PDF saved.',
  passPagesSaveFailed: 'The PDF could not be saved. Try again.',
  passPagesPrint: 'Print',
  passPagesSize: 'If a printed pass is not 8.5 cm wide, save the PDF and print that at 100% scale.',
  passLeftTitle: 'Left out:',
```

- [ ] **Step 2: Write the failing library tests**

Create `parent/src/lib/printRoot.test.js`:

```js
import { expect, it } from 'vitest';
import { startPrinting } from './printRoot.js';

it('marks <html> and adds the page rule, then removes both', () => {
  const classes = new Set(); const styles = [];
  const doc = {
    documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    createElement: () => { const el = { textContent: '', remove: () => styles.splice(styles.indexOf(el), 1) }; return el; },
    head: { appendChild: (el) => styles.push(el) },
  };
  const stop = startPrinting(doc, 'pass-printing', '@page { margin: 0; }');
  expect([...classes]).toEqual(['pass-printing']);
  expect(styles.map((s) => s.textContent)).toEqual(['@page { margin: 0; }']);
  stop();
  expect(classes.size + styles.length).toBe(0);
});
```

In `parent/src/lib/passRequests.test.js`, add `pageCount, readyPasses, requestStatus` to the import and append:

```js
describe('passes the adviser prints', () => {
  const r = (id, studentId, over = {}) => ({ id, studentId, displayName: `Old ${studentId}`, status: 'approved', method: 'self', printable: true, ...over });
  it('lists printable passes in class order with the current name and photo state', () => {
    const learners = [learner('A', { hasPhoto: false }), learner('B')];
    expect(readyPasses([r('1', 'B'), r('2', 'A'), r('3', 'A', { printable: false }), r('4', 'Z'), r('5', 'B', { status: 'pending', printable: false })], learners)).toEqual([
      { id: '2', studentId: 'A', displayName: 'NAME A', hasPhoto: false }, { id: '1', studentId: 'B', displayName: 'NAME B', hasPhoto: true }]);
    expect(readyPasses(null, null)).toEqual([]);
  });
  it('calls an approved request Approved only while it can be printed', () => {
    expect(requestStatus(r('1', 'A'))).toEqual({ label: S.passRequestApproved, chip: 'approved' });
    expect(requestStatus(r('1', 'A', { printable: false }))).toEqual({ label: S.passRequestEnded, chip: 'withdrawn' });
    expect(requestStatus({ status: 'declined' })).toEqual({ label: S.passRequestDeclined, chip: 'declined' });
  });
  it('counts four passes to a page', () => {
    expect([0, 1, 4, 5, 8, 40].map(pageCount)).toEqual([0, 1, 1, 2, 2, 10]);
  });
});
```

Run: `npm --prefix parent test -- src/lib/printRoot.test.js src/lib/passRequests.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement the library parts**

Create `parent/src/lib/printRoot.js`:

```js
// Printing one layer of the Parent App. While it is on, <html> carries `className` (the stylesheet hides
// everything else for print only then) and an @page rule is added, since @page cannot be scoped by a
// class. Returns a function that removes both, so printing any other page afterwards is untouched.
export function startPrinting(doc, className, pageRule) {
  const root = doc.documentElement;
  const style = doc.createElement('style');
  style.textContent = pageRule;
  doc.head.appendChild(style);
  root.classList.add(className);
  return () => { root.classList.remove(className); style.remove(); };
}
```

In `parent/src/screens/school/NewSlipSheet.jsx`, import it and replace the body of `startSlipPrinting` (and its comment) with:

```js
export const startSlipPrinting = (doc) => startPrinting(doc, SLIP_PRINTING, PAGE_RULE);
```

In `parent/src/lib/passRequests.js`: import `PASSES_PER_SHEET` from `../../../shared/tempPassCard.js`, add `approved: S.passRequestApproved` to `STATUS_LABEL`, and after `REPLACE_LABEL`:

```js
// An approved request whose pass was replaced, revoked or overtaken by the official ID has ended.
export const requestStatus = ({ status, printable }) => (status === 'approved' && !printable
  ? { label: S.passRequestEnded, chip: 'withdrawn' } : { label: STATUS_LABEL[status], chip: status });

// Approved passes this adviser can print now, in class list order.
export function readyPasses(requests, learners) {
  const byLearner = new Map((requests || []).filter((r) => r.printable).map((r) => [r.studentId, r.id]));
  return (learners || []).filter((l) => byLearner.has(l.studentId))
    .map(({ studentId, displayName, hasPhoto }) => ({ id: byLearner.get(studentId), studentId, displayName, hasPhoto }));
}
export const pageCount = (passes) => Math.ceil(passes / PASSES_PER_SHEET);
```

Run the two test files and `src/screens/school/NewSlipSheet.test.js`. Expected: PASS.

- [ ] **Step 4: Write the failing view tests**

Create `parent/src/screens/school/PassPrintView.test.js`:

```js
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';

vi.mock('../../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

import { PassPagesResult, PassReadyList, pagesText } from './PassPrintView.jsx';

const ready = [{ id: 'r1', studentId: 'A', displayName: 'ABAD, BEN', hasPhoto: false }, { id: 'r2', studentId: 'B', displayName: 'CRUZ, CARLA', hasPhoto: true }];
const list = (props) => renderToStaticMarkup(createElement(PassReadyList, { ready, picked: new Set(), busy: false, error: '', onToggle() {}, onToggleAll() {}, onMake() {}, ...props }));
const button = (html, label) => html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] || '';

describe('PassReadyList', () => {
  it('lists approved passes, marks a missing photo and gives the printing reminder', () => {
    const html = list();
    for (const text of ['ABAD, BEN', 'CRUZ, CARLA', S.passReadyHint]) expect(html).toContain(text);
    expect(html.split(S.passRequestNoPhoto)).toHaveLength(2);
    expect(button(html, S.passPagesMake)).toContain('disabled=""');
  });
  it('says how many pages the choice makes', () => {
    const html = list({ picked: new Set(['r1']) });
    expect(html).toContain('1 pass on 1 page');
    expect(button(html, S.passPagesMake)).not.toContain('disabled=""');
    expect([1, 3, 4, 5].map(pagesText)).toEqual(['1 pass on 1 page', '3 passes on 1 page', '4 passes on 1 page', '5 passes on 2 pages']);
  });
  it('switches Select all to Clear selection', () => {
    expect(list()).toContain(`>${S.passReadySelectAll}<`);
    expect(list({ picked: new Set(['r1', 'r2']) })).toContain(`>${S.passReadyClear}<`);
  });
  it('locks everything while making pages and shows a failure beside the button', () => {
    const html = list({ picked: new Set(['r1']), busy: true, error: 'No connection.' });
    for (const box of html.match(/<input[^>]*>/g)) expect(box).toContain('disabled=""');
    expect(button(html, S.passPagesMaking)).toContain('disabled=""');
    expect(html).toContain('No connection.');
  });
  it('stops at 40', () => {
    const many = Array.from({ length: 42 }, (_, i) => ({ id: `r${i}`, studentId: `${i}`, displayName: `L ${i}`, hasPhoto: true }));
    const html = list({ ready: many, picked: new Set(many.slice(0, 40).map((r) => r.id)) });
    expect(html.match(/<input[^>]*>/g)[41]).toContain('disabled=""');
    expect(html).toContain('You can make up to 40 passes at a time.');
  });
  it('explains an empty list', () => {
    expect(list({ ready: [] })).toContain(S.passReadyEmpty);
  });
});

describe('PassPagesResult', () => {
  const result = (props) => renderToStaticMarkup(createElement(PassPagesResult, { made: { pages: [{ url: 'blob:1' }], pdf: {}, leftOut: [] }, printReady: true, busy: false, message: '', onSave() {}, onPrint() {}, ...props }));
  it('offers Save PDF and Print once the pages are ready', () => {
    const html = result();
    expect(button(html, S.passPagesSave)).not.toContain('disabled=""');
    expect(button(html, S.passPagesPrint)).not.toContain('disabled=""');
    expect(html).toContain('src="blob:1"');
    expect(button(result({ printReady: false }), S.passPagesPrint)).toContain('disabled=""');
  });
  it('names every learner left out, and offers nothing when no page was made', () => {
    const html = result({ made: { pages: [], pdf: null, leftOut: [{ requestId: 'r1', name: 'ABAD, BEN', text: S.passLeftPhoto }] } });
    expect(html).toContain(`ABAD, BEN: ${S.passLeftPhoto}`);
    expect(html).not.toContain('<button');
    expect(html).not.toContain(S.passPagesDone);
  });
});
```

In `parent/src/screens/school/PassRequestSheet.test.js`: the `list` helper gains `method: 'office', onMethod() {}` (so older tests keep their meaning), and append:

```js
describe('who prints', () => {
  it('offers both choices with neither preselected, and holds the send until one is made', () => {
    const html = list({ picks: { S1: '' }, method: '' });
    for (const text of [S.passMethodTitle, S.passMethodOffice, S.passMethodOfficeHint, S.passMethodMissing]) expect(html).toContain(text);
    const radios = inputs(html, 'radio').filter((i) => i.includes('name="pass-method"'));
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).not.toContain('checked=""');
    expect(sendButton(html)).toContain('disabled=""');
    expect(sendButton(list({ picks: { S1: '' }, method: 'self' }))).not.toContain('disabled=""');
  });
  it('does not ask before a learner is ticked', () => {
    expect(list({ picks: {}, method: '' })).not.toContain(S.passMethodMissing);
  });
});
```

and in the `PassRequestHistory` block:

```js
  it('shows an approved request as Approved while printable and Ended after', () => {
    const approved = { ...base, reason: 'new', status: 'approved', method: 'self' };
    const html = history({ requests: [{ ...approved, id: 'a', displayName: 'ABAD, BEN', printable: true }, { ...approved, id: 'b', displayName: 'CRUZ, CARLA', printable: false }] });
    expect(row(html, 'ABAD, BEN')).toContain(`>${S.passRequestApproved}<`);
    expect(row(html, 'CRUZ, CARLA')).toContain(`>${S.passRequestEnded}<`);
    expect(html).not.toContain(S.passRequestWithdraw);
  });
```

`inputs(replace, 'radio')` assertions in older tests look at one learner's row, so the new radios do not affect them; if one looks at the whole list, narrow it to `name="pass-reason-`.

Run: `npm --prefix parent test -- src/screens/school/PassPrintView.test.js src/screens/school/PassRequestSheet.test.js`
Expected: FAIL.

- [ ] **Step 5: Create the Ready to print view**

Create `parent/src/screens/school/PassPrintView.jsx`:

```jsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import S from '../../strings.js';
import { schoolError } from '../../lib/school.js';
import { saveWithFallback } from '../../lib/sf2.js';
import { startPrinting } from '../../lib/printRoot.js';
import { pageCount, readyPasses } from '../../lib/passRequests.js';
import { makePassPages, releasePages } from '../../lib/passPages.js';
import { MAX_PENDING_PASS_REQUESTS } from '../../../../shared/tempPassRequests.js';
import { Banner, Btn } from '../../components/ui.jsx';

export const PASS_PRINTING = 'pass-printing';
// The page pictures already hold the margins.
const PAGE_RULE = '@page { size: A4 portrait; margin: 0; }';

export function pagesText(n) {
  const pages = pageCount(n);
  return (n === 1 ? S.passReadyPagesOne : pages === 1 ? S.passReadyPagesSingle : S.passReadyPagesMany).replace('{n}', n).replace('{pages}', pages);
}

// The approved passes and what the choice makes. Kept apart from the view so it renders on its own in tests.
export function PassReadyList({ ready, picked, busy, error, onToggle, onToggleAll, onMake }) {
  if (ready.length === 0) return <p className="class-note">{S.passReadyEmpty}</p>;
  const count = ready.filter((r) => picked.has(r.id)).length;
  const most = Math.min(ready.length, MAX_PENDING_PASS_REQUESTS);
  const full = count >= MAX_PENDING_PASS_REQUESTS;
  return (
    <>
      <Banner>{S.passReadyHint}</Banner>
      <button type="button" className="class-link" disabled={busy} onClick={onToggleAll}>{count === most ? S.passReadyClear : S.passReadySelectAll}</button>
      <ul className="pass-list" aria-label={S.passReadyTab}>
        {ready.map(({ id, displayName, hasPhoto }) => (
          <li key={id} className="pass-row">
            <label className="pass-pick">
              <input type="checkbox" checked={picked.has(id)} disabled={busy || (full && !picked.has(id))} onChange={() => onToggle(id)} />
              <span className="photo-row-body"><span className="photo-row-name">{displayName}</span></span>
              {!hasPhoto && <span className="class-chip class-chip--withdrawn">{S.passRequestNoPhoto}</span>}
            </label>
          </li>
        ))}
      </ul>
      {error && <Banner tone="danger">{error}</Banner>}
      {full && ready.length > MAX_PENDING_PASS_REQUESTS && <Banner>{S.passReadyMax.replace('{n}', MAX_PENDING_PASS_REQUESTS)}</Banner>}
      {count > 0 && <p className="class-note" role="status">{pagesText(count)}</p>}
      <Btn disabled={busy || count === 0} onClick={onMake} style={{ width: '100%' }}>{busy ? S.passPagesMaking : S.passPagesMake}</Btn>
    </>
  );
}

// Save and Print are separate taps from Make pages: phones allow sharing and printing only right after a tap.
export function PassPagesResult({ made, printReady, busy, message, onSave, onPrint }) {
  return (
    <div className="pass-pages">
      {made.leftOut.length > 0 && (
        <div role="alert" className="p-banner p-banner--warn pass-skipped">
          <span>{S.passLeftTitle}</span>
          <ul>{made.leftOut.map((l) => <li key={l.requestId}>{`${l.name}: ${l.text}`}</li>)}</ul>
        </div>
      )}
      {made.pages.length > 0 && (
        <>
          <Banner>{S.passPagesDone}</Banner>
          <div className="pass-previews">{made.pages.map(({ url }, i) => <img key={url} src={url} alt={`Page ${i + 1}`} />)}</div>
          <p className="class-note">{S.passPagesSize}</p>
          {message && <p className="class-note" role="status">{message}</p>}
          <div className="pass-pages-actions">
            <Btn disabled={busy} onClick={onSave}>{S.passPagesSave}</Btn>
            <Btn variant="ghost" disabled={busy || !printReady} onClick={onPrint}>{S.passPagesPrint}</Btn>
          </div>
        </>
      )}
    </div>
  );
}

// Approved temporary passes as a PDF or on the adviser's printer (spec 2026-12-10). Pages live only while
// this view shows this choice: changing it, leaving the view or losing an approval discards them.
export default function PassPrintView({ sectionId, classLabel, requests, learners }) {
  const ready = useMemo(() => readyPasses(requests, learners), [requests, learners]);
  const [picked, setPicked] = useState(() => new Set());
  const selected = useMemo(() => ready.filter((r) => picked.has(r.id)), [ready, picked]);
  const choice = selected.map((r) => r.id).join(',');
  const [made, setMade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loaded, setLoaded] = useState(0); // print pictures the browser has ready
  const run = useRef(0);
  const lock = useRef(false);

  // A run started for another choice (or a view since closed) is dropped when it finishes.
  useEffect(() => () => { run.current += 1; setMade(null); setError(''); setMessage(''); }, [choice]);
  useEffect(() => () => releasePages(made?.pages), [made]);
  const printing = Boolean(made?.pages.length);
  useEffect(() => (printing ? startPrinting(document, PASS_PRINTING, PAGE_RULE) : undefined), [printing]);

  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const toggleAll = () => {
    const all = ready.slice(0, MAX_PENDING_PASS_REQUESTS).map((r) => r.id);
    setPicked(selected.length === all.length ? new Set() : new Set(all));
  };
  const make = async () => {
    if (lock.current || !selected.length) return;
    lock.current = true;
    const mine = ++run.current;
    const isCurrent = () => mine === run.current;
    setBusy(true); setMade(null); setLoaded(0); setError(''); setMessage('');
    try {
      const result = await makePassPages({ sectionId, classLabel, requests: selected }, { isCurrent });
      if (result && isCurrent()) setMade(result); else releasePages(result?.pages);
    } catch (e) { if (isCurrent()) setError(schoolError(e, S.passPagesFailed)); }
    finally { lock.current = false; setBusy(false); }
  };
  const save = async () => {
    if (lock.current || !made?.pdf) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const outcome = await saveWithFallback(made.pdf);
      if (outcome === 'shared' || outcome === 'downloaded') setMessage(S.passPagesSaved);
    } catch { setMessage(S.passPagesSaveFailed); }
    finally { lock.current = false; setBusy(false); }
  };

  return (
    <>
      <PassReadyList ready={ready} picked={picked} busy={busy} error={error} onToggle={toggle} onToggleAll={toggleAll} onMake={make} />
      {made && <PassPagesResult made={made} printReady={loaded >= made.pages.length} busy={busy} message={message} onSave={save} onPrint={() => window.print()} />}
      {printing && createPortal(
        <div className="pass-print-root">
          {made.pages.map(({ url }) => <div key={url} className="pass-print-page"><img src={url} alt="" onLoad={() => setLoaded((n) => n + 1)} /></div>)}
        </div>, document.body)}
    </>
  );
}
```

React runs the `[choice]` cleanup on unmount too; confirm React 19 gives no warning for the state updates there, and if it does, move them to the effect body behind a first-run guard while keeping `run.current += 1` in the cleanup.

In `parent/src/screens/school/ClassTab.css`, after the slip print rules:

```css
/* Printing approved temporary passes (spec 2026-12-10). */
.pass-method { display: grid; gap: 4px; margin: 0 0 16px; padding: 0; border: 0; }
.pass-method legend { margin-bottom: 4px; padding: 0; font-weight: 600; }
.pass-method label { display: flex; align-items: flex-start; gap: 12px; min-height: 48px; padding: 4px 0; cursor: pointer; }
.pass-method input { flex: 0 0 auto; width: 22px; height: 22px; margin: 2px 0 0; scroll-margin-bottom: 96px; }
.pass-method small { display: block; color: var(--t-muted); font-size: 13px; line-height: 1.4; }
.pass-pages { margin-top: 16px; }
.pass-previews { display: flex; gap: 8px; margin: 12px 0; overflow-x: auto; }
.pass-previews img { flex: 0 0 auto; width: 120px; height: auto; border: 1px solid var(--t-border); border-radius: 4px; }
.pass-pages-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.pass-pages-actions .p-btn { flex: 1 1 0; }
.pass-print-root { display: none; }
@media print {
  /* Only while PassPrintView's print portal is mounted (it adds pass-printing to <html> and the @page rule). */
  html.pass-printing, html.pass-printing body { margin: 0; padding: 0; }
  html.pass-printing body > *:not(.pass-print-root) { display: none !important; }
  html.pass-printing .pass-print-root { display: block; }
  /* 1 mm short of A4 so rounding never adds a blank page; the foot of a page is white. */
  html.pass-printing .pass-print-page { height: 296mm; overflow: hidden; break-inside: avoid; }
  html.pass-printing .pass-print-page:not(:last-child) { break-after: page; }
  html.pass-printing .pass-print-page img { display: block; width: 210mm; height: 297mm; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
```

- [ ] **Step 6: Wire the request sheet**

In `parent/src/screens/school/PassRequestSheet.jsx`:

- Imports: add `readyPasses, requestStatus` from `../../lib/passRequests.js` (drop `STATUS_LABEL` if unused), `PASS_PRINT_METHODS` from `shared/tempPassRequests.js`, and `import PassPrintView from './PassPrintView.jsx';`.
- Above `PassRequestList`:

```jsx
const METHOD_TEXT = { self: [S.passMethodSelf, S.passMethodSelfHint], office: [S.passMethodOffice, S.passMethodOfficeHint] };
```

- `PassRequestList` takes `method` and `onMethod`. Between the learner list and the note:

```jsx
      <fieldset className="pass-method" disabled={busy}>
        <legend>{S.passMethodTitle}</legend>
        {PASS_PRINT_METHODS.map((value) => (
          <label key={value}>
            <input type="radio" name="pass-method" value={value} checked={method === value} onChange={() => onMethod(value)} />
            <span>{METHOD_TEXT[value][0]}<small>{METHOD_TEXT[value][1]}</small></span>
          </label>
        ))}
      </fieldset>
```

  In the foot, after the `unchosen` banner: `{count > 0 && !method && <Banner tone="warn">{S.passMethodMissing}</Banner>}`; Send's `disabled` gains `|| !method`.
- `PassRequestHistory`: `const { label, chip } = requestStatus(request);` and the chip becomes `<span className={`class-chip class-chip--${chip}`}>{label}</span>`.
- In `PassRequestSheet`: the view comment becomes `'choose' | 'ready' | 'sent'`; add `const [method, setMethod] = useState('');` and `const readyCount = readyPasses(requests, learners).length;`.
- `send`: also return early when `!method`; send `{ sectionId, items, note: note.trim(), method }`; after success also `setMethod('')`.
- The switch becomes three buttons:

```jsx
        {[['choose', S.passRequestChoose], ['ready', readyCount ? `${S.passReadyTab} (${readyCount})` : S.passReadyTab], ['sent', S.passRequestHistory]].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={view === key} disabled={busy} onClick={() => show(key)}>{label}</button>
        ))}
```

- Pass `method={method} onMethod={setMethod}` to `PassRequestChoosing`.
- Replace `{!choosing && requests && <PassRequestHistory ... />}` with:

```jsx
      {view === 'ready' && requests && <PassPrintView sectionId={sectionId} classLabel={classLabel} requests={requests} learners={learners} />}
      {view === 'sent' && requests && <PassRequestHistory requests={requests} busy={busy} onWithdraw={withdraw} />}
```

In `ClassTab.css`, let three switch labels wrap on narrow phones: `.pass-switch button { flex: 1 1 0; min-width: 0; padding: 4px 8px; line-height: 1.2; }`.

- [ ] **Step 7: Run the Parent tests, build and check the size**

```bash
npm --prefix parent test
npm --prefix parent run build
cd parent && node scripts/checkSize.mjs && cd ..
npx vitest run shared/theme
```

Expected: PASS; initial-load total under 260 KB; `passPages`, `passCanvas` and `jpegPdf` are not in the eager list. If the build needs configuration that is not present, do not create an `.env`; report that the size was not measured. Remove `parent/dist` only if it did not exist before.

- [ ] **Step 8: Commit**

```bash
git add parent/src/lib/printRoot.js parent/src/lib/printRoot.test.js parent/src/lib/passRequests.js parent/src/lib/passRequests.test.js parent/src/screens/school/PassPrintView.jsx parent/src/screens/school/PassPrintView.test.js parent/src/screens/school/PassRequestSheet.jsx parent/src/screens/school/PassRequestSheet.test.js parent/src/screens/school/NewSlipSheet.jsx parent/src/screens/school/ClassTab.css parent/src/strings.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(parent): advisers ask to print, then save or print approved passes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Release checklist, every suite, and a look at the real output

**Files:**
- Create: `docs/releases/2026-12-10-adviser-pass-printing/README.md`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: the checklist the release follows, and evidence that the pages look right.

- [ ] **Step 1: Run every suite**

```bash
npm test
npm --prefix parent test
npm --prefix functions test
node scripts/syncShared.mjs
firebase emulators:exec --only firestore,auth --project demo-bnhs "cd functions && npx vitest run test/emulator --no-file-parallelism"
```

Expected: PASS. Known slow test: `sectionEditing.test.js` "two coordinators move sections concurrently" can exceed its 5 s limit; if it is the only failure, re-run that file with `--testTimeout=60000` and report both results.

- [ ] **Step 2: Look at the output (controller, with the Browser tools)**

In the scratchpad (not the repository), make a small page served by Vite that calls `drawPage` and `jpegPdf` with made-up learners: one with a photo, one without, one with a very long name, and one with a long SHS section line; and a second page with one pass. Beside it, render the SIMS `TempPassCard` with the same data. Check:

- the canvas card matches the SVG card: positions, squeezed texts, letter spacing, rotated title, dashed frame;
- unused spaces are blank;
- the PDF opens, has two A4 pages, and the QR on a rendered page decodes to its code;
- printing to PDF from the Parent view gives exactly as many pages as were made, with no blank page;
- at 375 px and 320 px the request sheet's three views fit in light and dark themes.

Report what was checked and what was not. Use no real learner data.

- [ ] **Step 3: Write the checklist**

Create `docs/releases/2026-12-10-adviser-pass-printing/README.md`. Before writing, read the newest records under `docs/audits/deployments/` (at least every one dated 2026-12-04 or later) and `docs/releases/2026-11-28-temp-pass-request-switch/README.md`, whose format and exact commands this checklist follows. It must contain:

- Status line "nothing here has been deployed" and a link to the spec.
- The live bases, each with the record it comes from: SIMS release tree and hosting version, Parent version, function count and the current revisions of the six changed functions. Mark any value that no record states as "read from production first".
- **Before release:** principal's name and title set in Settings; tell administrators and Grade Level Coordinators that they approve adviser printing under ID Cards → Requests.
- **Step 1, Functions by name only:** `approveTempPassRequestsFn` and `getApprovedTempPassesFn` (new); `requestTempPassesFn`, `getTempPassRequestsFn`, `listTempPassRequestsFn`, `fulfilTempPassRequestsFn`, `markTempPassRequestsPrintedFn`, `declineTempPassRequestFn` (changed). Prepared tree, `apply-pass-check.mjs`, junction, `--config`, temporary `.env`, live-source comparison, pre- and post-checks and suites, as in the earlier checklist. Do not include `onScanEventCreated`.
- **Step 2, SIMS:** never a root build; port onto the live release tree. List the files from Tasks 1–3, including `shared/tempPassCard.js`, `shared/tempPass.js`, `shared/tempPassRequests.js` and the snapshot file. Copy a file only if the tree's copy equals the source it came from; otherwise hand-port. `.firebaserc` beside the hosting config, reCAPTCHA key and no local addresses in the bundle, `camera=(self)`, byte-check.
- **Step 3, Parent App:** `npm run deploy:parent` from merged `master`; byte-check and record (`AGENTS.md`). Not before steps 1 and 2 are done.
- **After release:** one adviser asks for two learners (one with a photo, one without) to print themselves; a Grade Level Coordinator approves; the inbox notice arrives; Save PDF and Print from a phone and from a computer; measure 85 × 134.8 mm and the 1 × 1 inch photo area; scan both at the gate; approve a Lost request and confirm the old pass is refused; confirm the Logistic Operator has no approve control; confirm an office request still works; record the release.
- **Known limitations** from the spec, plus: some phone browsers add their own print margins, so the PDF is the dependable way to get the exact size.
- **Rollback:** Parent, then SIMS, from Hosting release history; functions by sending Cloud Run traffic to the noted revisions. Approved requests stay in the data; the older functions ignore them, and their passes keep working at the gate.

- [ ] **Step 4: Commit**

```bash
git add docs/releases/2026-12-10-adviser-pass-printing/README.md
git -c gc.auto=0 -c maintenance.auto=false commit -m "docs: release checklist for adviser pass printing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
