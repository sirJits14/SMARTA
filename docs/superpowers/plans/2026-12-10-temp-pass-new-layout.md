# New Temporary ID Pass Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Print temporary ID passes in the school's new design, with the principal's signature uploaded in SIMS Settings and kept on the server.

**Architecture:** `shared/tempPassCard.js` stays the one list of shapes that SIMS draws as SVG and the Parent App on a canvas; its contents become the new artwork, plus gradient fills, a bundled font and a signature image. The signature is one Firestore document that no client can read; three new callables manage it, and `getApprovedTempPassesFn` hands it to advisers with an approved pass.

**Tech Stack:** Firebase Functions v2 + Firestore, React 19 + Vite (SIMS root app and `parent/`), plain JS in `shared/`, SVG, Canvas 2D, `FontFace`, Vitest (`renderToStaticMarkup`, no DOM), Firebase emulators.

Spec: `docs/superpowers/specs/2026-12-10-temp-pass-new-layout-design.md`.

## Global Constraints

- Card 79.3 × 134.8 mm on a 1176 × 2000 canvas; A4 portrait, 2 × 2, 4 mm gaps, 8 mm from the top, centered across. Unused spaces stay blank.
- The LRN is not drawn. Passes still require and record it; callable answers keep their `lrn` field.
- No photo: a dashed frame reading `Attach photo` and `1.5 × 1.5 in`.
- The signature lives only in `settings/principal_signature`. PNG, at most 100 KB and 1000 × 600 pixels. Never in the repository, app files, audit rows or logs.
- A signature is usable only while its `principalName` equals the one in `settings/app`, ignoring case and extra spaces.
- Upload, replace, remove: administrators. Reading: `canManagePasses` (administrator, Grade Level Coordinator, Logistic Operator), and the adviser through `getApprovedTempPassesFn` with at least one printable pass.
- No usable signature: the card prints with a blank space. Signature or font that fails to load: nothing is prepared or issued.
- **The real signature and the user's original artwork file are never used in tests, samples, commits or pull requests.** The repository is public. Use only the covered reference in `docs/superpowers/specs/assets/` and made-up learners, names and signatures.
- No new dependencies; never run `npm install` in a worktree (`node_modules` folders are junctions). No rules, index, Storage or kiosk change.
- All Parent App copy lives in `parent/src/strings.js`; no string may contain `location`, `tracking` or `live` (also inside other words). Parent initial load stays under 260 KB. Keep the theme choice only in Settings > Appearance and the Sessions calendar button icon-only.
- Work on branch `claude/temp-pass-new-layout`. Commit with `git -c gc.auto=0 -c maintenance.auto=false commit` and end every message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push.
- Never kill processes by name.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `shared/principalSignature.js` | create | File limits and check, whose signature it is, data URL |
| `functions/src/handlers/principalSignature.js` | create | Save, remove, read the signature |
| `functions/src/handlers/tempPassRequests.js`, `functions/index.js` | modify | Adviser gets the signature; three exports |
| `shared/passFont/` | create | Poppins files, license and loader |
| `scripts/syncShared.mjs` | modify | Keep the font out of the functions package |
| `shared/tempPassCard.js` | rewrite | The new artwork and page positions |
| `src/components/TempPassPrintable.jsx`, `src/pages/tempPassPrintLayout.js` | modify | SVG drawing and print size |
| `parent/src/lib/passCanvas.js` | modify | Canvas drawing |
| `src/lib/signatureImage.js` | create | Photo of a signature → black ink on nothing |
| `src/data/principalSignature.js` | create | SIMS calls |
| `src/components/PrincipalSignatureCard.jsx`, `src/pages/SettingsPage.jsx` | create, modify | Upload, replace, remove |
| `src/pages/idCards/usePassPrinting.js` | modify | Load font and signature before issuing |
| `parent/src/lib/passPages.js`, `parent/src/strings.js` | modify | Load font and signature; new width in the hint |
| `docs/releases/2026-12-10-temp-pass-new-layout/README.md` | create | Release checklist |

Commands used throughout (Git Bash, from the worktree root):

- Root tests: `npx vitest run <files>`. Parent tests: `(cd parent && npx vitest run <files>)`.
- Emulator tests: `node scripts/syncShared.mjs && firebase emulators:exec --only firestore,auth --project demo-bnhs "cd functions && npx vitest run <files> --no-file-parallelism"`
- Rules tests: `firebase emulators:exec --only firestore --project demo-bnhs "npx vitest run -c vitest.rules.config.js <files>"`

---

### Task 1: Keep the signature on the server

**Files:**
- Create: `shared/principalSignature.js`, `shared/principalSignature.test.js`, `functions/src/handlers/principalSignature.js`, `functions/test/emulator/principalSignature.test.js`
- Modify: `functions/src/handlers/tempPassRequests.js` (`getApprovedTempPasses`), `functions/index.js`
- Test: also `functions/test/emulator/tempPassRequests.test.js`, `tests/rules/tempPasses.test.js`

**Interfaces:**
- Produces (shared): `SIGNATURE_MAX_BYTES`, `SIGNATURE_MAX` (`{ width, height }`), `signatureBytesError(bytes) → string`, `samePrincipal(a, b) → boolean`, `signatureStatus(record, principalName) → 'none' | 'ready' | 'name-changed'`, `usableSignature(record, principalName) → base64 | null`, `signatureDataUrl(base64) → string`.
- Produces (callables): `savePrincipalSignatureFn({ contentBase64, principalName }) → { ok: true }`; `removePrincipalSignatureFn({}) → { removed: 0 | 1 }`; `getPrincipalSignatureFn({ principalName }) → { status, contentBase64 }` (`contentBase64` is `null` unless `ready`); `getApprovedTempPassesFn` also returns `signature: base64 | null`.

- [ ] **Step 1: Write the failing shared test** — `shared/principalSignature.test.js`

```js
import { describe, expect, it } from 'vitest';
import { SIGNATURE_MAX_BYTES, samePrincipal, signatureBytesError, signatureDataUrl, signatureStatus, usableSignature } from './principalSignature.js';

// The start of a PNG: its mark, then the size.
const png = (width, height, length = 200) => {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

describe('signatureBytesError', () => {
  it('accepts a PNG up to the limits', () => {
    expect(signatureBytesError(png(1000, 600))).toBe('');
    expect(signatureBytesError(png(10, 10, SIGNATURE_MAX_BYTES))).toBe('');
  });
  it.each([
    ['too many bytes', png(10, 10, SIGNATURE_MAX_BYTES + 1)], ['too wide', png(1001, 10)], ['too tall', png(10, 601)],
    ['no width', png(0, 10)], ['a JPEG', new Uint8Array([0xff, 0xd8, 0xff, ...Array(60).fill(0)])], ['nothing', new Uint8Array(0)],
    ['a cut-off PNG', png(10, 10).slice(0, 20)],
  ])('refuses %s', (_, bytes) => { expect(signatureBytesError(bytes)).not.toBe(''); });
});

describe('whose signature it is', () => {
  it('ignores case and extra spaces, and never matches a blank name', () => {
    expect(samePrincipal(' Maria  Santos ', 'MARIA SANTOS')).toBe(true);
    expect(samePrincipal('Maria Santos', 'Mario Santos')).toBe(false);
    expect(samePrincipal('', '')).toBe(false);
    expect(samePrincipal(undefined, undefined)).toBe(false);
  });
  it('is usable only for the principal it was uploaded for', () => {
    const record = { png: 'QUJD', principalName: 'Maria Santos' };
    expect([signatureStatus(record, 'MARIA SANTOS'), usableSignature(record, 'MARIA SANTOS')]).toEqual(['ready', 'QUJD']);
    expect([signatureStatus(record, 'Jose Reyes'), usableSignature(record, 'Jose Reyes')]).toEqual(['name-changed', null]);
    expect([signatureStatus(undefined, 'Maria Santos'), usableSignature(undefined, 'Maria Santos')]).toEqual(['none', null]);
  });
});

it('makes a data URL, or nothing', () => {
  expect(signatureDataUrl('QUJD')).toBe('data:image/png;base64,QUJD');
  expect(signatureDataUrl(null)).toBe('');
});
```

- [ ] **Step 2: Run it** — `npx vitest run shared/principalSignature.test.js`. Expected: FAIL, cannot find `./principalSignature.js`.

- [ ] **Step 3: Create `shared/principalSignature.js`**

```js
// The principal's signature on temporary passes (spec 2026-12-10 new layout), shared by SIMS, the Parent App
// and Functions. The picture is kept in settings/principal_signature, which no client can read.
export const SIGNATURE_MAX_BYTES = 100 * 1024;
export const SIGNATURE_MAX = { width: 1000, height: 600 };
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];

const plain = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
export const samePrincipal = (a, b) => plain(a) !== '' && plain(a) === plain(b);

// record: the stored document. A signature never prints above another person's name.
export function signatureStatus(record, principalName) {
  if (!record?.png) return 'none';
  return samePrincipal(record.principalName, principalName) ? 'ready' : 'name-changed';
}
export const usableSignature = (record, principalName) => (signatureStatus(record, principalName) === 'ready' ? record.png : null);
export const signatureDataUrl = (base64) => (base64 ? `data:image/png;base64,${base64}` : '');

const number = (bytes, at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
export function signatureBytesError(bytes) {
  if (bytes.length > SIGNATURE_MAX_BYTES) return 'The signature must be 100 KB or smaller.';
  if (bytes.length < 33 || PNG_START.some((value, i) => bytes[i] !== value)) return 'The signature must be a PNG image.';
  const width = number(bytes, 16);
  const height = number(bytes, 20);
  if (!width || !height || width > SIGNATURE_MAX.width || height > SIGNATURE_MAX.height) return 'The signature must be at most 1000 × 600 pixels.';
  return '';
}
```

- [ ] **Step 4: Run it again.** Expected: PASS.

- [ ] **Step 5: Write the failing emulator and rules tests.** Create `functions/test/emulator/principalSignature.test.js`:

```js
import { beforeEach, describe, expect, it } from 'vitest';
import { db, auth, clearAll, clearAllAuthUsers } from './helpers.js';
import { savePrincipalSignatureFn, removePrincipalSignatureFn, getPrincipalSignatureFn } from '../../index.js';

// Made up: a 1 × 1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const NAME = 'Maria Santos';
const staff = {
  admin: { role: 'admin' }, glc7: { role: 'glc', gradeLevel: 7 }, logistic: { role: 'logistic' }, jhs: { role: 'jhs_coord' },
};
const stored = async () => (await db().doc('settings/principal_signature').get()).data();
const audits = async () => (await db().collection('audit_log').where('targetId', '==', 'principal_signature').get()).docs.map((d) => d.data());
const as = (who, data = {}) => ({ app: { appId: 'local-test' }, auth: { uid: who, token: {
  email: `${who}@x.test`, email_verified: true, auth_time: Math.floor(Date.now() / 1000) + 5, firebase: { sign_in_provider: 'password' },
} }, data });
const save = (who = 'admin', over = {}) => savePrincipalSignatureFn.run(as(who, { contentBase64: PNG, principalName: NAME, ...over }));
const remove = (who = 'admin') => removePrincipalSignatureFn.run(as(who));
const get = (who = 'admin', principalName = NAME) => getPrincipalSignatureFn.run(as(who, { principalName }));

beforeEach(async () => {
  await clearAll(); await clearAllAuthUsers();
  await db().doc('settings/app').set({ principalName: NAME, principalTitle: 'Principal IV' });
  for (const [who, profile] of Object.entries(staff)) {
    await db().doc(`users/${who}@x.test`).set({ uid: who, ...profile });
    await auth().createUser({ uid: who, email: `${who}@x.test`, password: 'local-test-password' });
  }
  await auth().createUser({ uid: 'parent', email: 'parent@x.test', emailVerified: true, password: 'local-test-password' });
});

describe('saving', () => {
  it('stores the picture with the principal it belongs to, and audits without it', async () => {
    await expect(save()).resolves.toEqual({ ok: true });
    expect(await stored()).toMatchObject({ png: PNG, principalName: NAME, updatedBy: 'admin@x.test', updatedAt: expect.anything() });
    const rows = await audits();
    expect(rows).toEqual([expect.objectContaining({ action: 'principalSignature.saved', actorUid: 'admin@x.test', targetType: 'settings', details: {} })]);
    expect(JSON.stringify(rows)).not.toContain(PNG);
  });
  it.each(['glc7', 'logistic', 'jhs', 'parent'])('is refused for %s, as is removing', async (who) => {
    await expect(save(who)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(remove(who)).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await stored()).toBeUndefined();
  });
  it.each([['nothing', undefined], ['text', 'not base64!'], ['another kind of file', Buffer.from('a'.repeat(60)).toString('base64')],
    ['too much', 'A'.repeat(150 * 1024)]])('refuses %s', async (_, contentBase64) => {
    await expect(save('admin', { contentBase64 })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(await stored()).toBeUndefined();
  });
  it('needs a saved principal, the same one the administrator saw', async () => {
    await expect(save('admin', { principalName: 'Jose Reyes' })).rejects.toMatchObject({ code: 'failed-precondition' });
    await db().doc('settings/app').update({ principalName: ' ' });
    await expect(save('admin', { principalName: ' ' })).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(await stored()).toBeUndefined();
  });
});

describe('reading', () => {
  it.each(['admin', 'glc7', 'logistic'])('is for staff who print passes (%s)', async (who) => {
    expect(await get(who)).toEqual({ status: 'none', contentBase64: null });
    await save();
    expect(await get(who)).toEqual({ status: 'ready', contentBase64: PNG });
  });
  it.each(['jhs', 'parent'])('is refused for %s', async (who) => {
    await save();
    await expect(get(who)).rejects.toMatchObject({ code: 'permission-denied' });
  });
  it('gives no picture once the principal changes, and gives it again if the name returns', async () => {
    await save();
    await db().doc('settings/app').update({ principalName: 'Jose Reyes' });
    expect(await get('logistic', 'Jose Reyes')).toEqual({ status: 'name-changed', contentBase64: null });
    await db().doc('settings/app').update({ principalName: ' MARIA  SANTOS' });
    expect(await get('logistic', NAME)).toEqual({ status: 'ready', contentBase64: PNG });
  });
  it('refuses a screen that still shows an earlier principal', async () => {
    await save();
    await expect(get('logistic', 'Jose Reyes')).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});

it('removes it once, and says so when there was none', async () => {
  await save();
  expect(await remove()).toEqual({ removed: 1 });
  expect(await remove()).toEqual({ removed: 0 });
  expect(await stored()).toBeUndefined();
  expect((await audits()).map((r) => r.action).sort()).toEqual(['principalSignature.removed', 'principalSignature.saved']);
});
```

In `functions/test/emulator/tempPassRequests.test.js`, inside `describe('passes the adviser prints (spec 2026-12-10)')`, after the "can be opened again as often as needed" test, add:

```js
    it('brings the principal’s signature only with a printable pass and only under the right name', async () => {
      const signature = db().doc('settings/principal_signature');
      const id = await selfFiled('S1');
      await signature.set({ png: 'QUJD', principalName: PRINCIPAL.principalName });
      expect(await open([id])).toMatchObject({ passes: [], signature: null });
      await approve([id]);
      expect(await open([id])).toMatchObject({ passes: [{ requestId: id }], signature: 'QUJD' });
      await signature.update({ principalName: 'Someone Else' });
      expect((await open([id])).signature).toBeNull();
      await signature.delete();
      expect((await open([id])).signature).toBeNull();
    });
```

In `tests/rules/tempPasses.test.js`, before `describe('logistic operator account states'`, add:

```js
// Only functions read it (spec 2026-12-10 new layout).
describe('the principal’s signature', () => {
  beforeEach(() => seed(env, (db) => db.doc('settings/principal_signature').set({ png: 'QUJD', principalName: 'Maria Santos' })));
  for (const [label, who] of [['administrator', STAFF], ['role admin', ADMIN_NEW], ['coordinator', GLC8], ['logistic operator', LOGISTIC],
    ['kiosk', KIOSK], ['guardian', GUARDIAN_A], ['anonymous sign-in', ANON]]) {
    it(`is closed to the ${label}`, async () => {
      const ref = as(env, who).doc('settings/principal_signature');
      await refused(ref.get());
      await refused(ref.set({ png: 'X' }));
      await refused(ref.delete());
      await refused(as(env, who).collection('settings').get());
    });
  }
});
```

- [ ] **Step 6: Run them.** Emulator tests for `test/emulator/principalSignature.test.js test/emulator/tempPassRequests.test.js`: expected FAIL (the three exports and `signature` are missing). Rules tests for `tests/rules/tempPasses.test.js`: expected PASS already, because no rule matches the document. If a rules test fails, stop and report it.

- [ ] **Step 7: Create `functions/src/handlers/principalSignature.js`**

```js
import { FieldValue } from 'firebase-admin/firestore';
import { CallableError } from '../errors.js';
import { auditRow } from '../audit.js';
import { canManagePasses } from '../../shared/tempPass.js';
import { SIGNATURE_MAX_BYTES, samePrincipal, signatureBytesError, signatureStatus, usableSignature } from '../../shared/principalSignature.js';

// The principal's signature on temporary passes (spec 2026-12-10 new layout). No rule opens this document to
// clients: staff who print passes read it here, and advisers through getApprovedTempPasses.
export const SIGNATURE_DOC = 'settings/principal_signature';
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const DENIED = 'Temporary passes are for administrators, grade level coordinators and logistic operators.';
const NAME_CHANGED = 'The principal’s name changed. Reload the page and try again.';
const fail = (code, message) => { throw new CallableError(code, message); };
const row = (email, action) => auditRow({ action, actorType: 'staff', actorUid: email, targetType: 'settings', targetId: 'principal_signature' });

// Administrators only (adminCall). principalName is the name shown beside the preview, so a signature is never
// tied to a name another administrator saved meanwhile.
export async function savePrincipalSignature({ db, email }, { contentBase64, principalName }) {
  if (typeof contentBase64 !== 'string' || contentBase64.length > Math.ceil(SIGNATURE_MAX_BYTES * 4 / 3) + 4
      || !BASE64.test(contentBase64)) fail('invalid-argument', 'The signature must be a PNG image of 100 KB or less.');
  const problem = signatureBytesError(Buffer.from(contentBase64, 'base64'));
  if (problem) fail('invalid-argument', problem);
  return db.runTransaction(async (tx) => {
    const saved = String((await tx.get(db.doc('settings/app'))).data()?.principalName ?? '').trim();
    if (!saved) fail('failed-precondition', 'Save the principal’s name first.');
    if (!samePrincipal(saved, principalName)) fail('failed-precondition', NAME_CHANGED);
    tx.set(db.doc(SIGNATURE_DOC), { png: contentBase64, principalName: saved, updatedAt: FieldValue.serverTimestamp(), updatedBy: email });
    tx.set(db.collection('audit_log').doc(), row(email, 'principalSignature.saved'));
    return { ok: true };
  });
}

// Administrators only (adminCall).
export function removePrincipalSignature({ db, email }) {
  return db.runTransaction(async (tx) => {
    const ref = db.doc(SIGNATURE_DOC);
    if (!(await tx.get(ref)).exists) return { removed: 0 };
    tx.delete(ref);
    tx.set(db.collection('audit_log').doc(), row(email, 'principalSignature.removed'));
    return { removed: 1 };
  });
}

// principalName is the name the caller is about to print: a screen with an earlier one must not get this signature.
export async function getPrincipalSignature({ db, profile }, { principalName }) {
  if (!canManagePasses(profile)) fail('permission-denied', DENIED);
  const [settings, signature] = await Promise.all([db.doc('settings/app').get(), db.doc(SIGNATURE_DOC).get()]);
  const saved = settings.data()?.principalName;
  if (!samePrincipal(saved, principalName)) fail('failed-precondition', NAME_CHANGED);
  return { status: signatureStatus(signature.data(), saved), contentBase64: usableSignature(signature.data(), saved) };
}
```

In `functions/index.js`, import the handlers below the `tempPassRequests.js` import:

```js
import { savePrincipalSignature, removePrincipalSignature, getPrincipalSignature } from './src/handlers/principalSignature.js';
```

and after `getApprovedTempPassesFn` export:

```js
// The principal's signature on temporary passes (spec 2026-12-10 new layout): administrators upload it in
// Settings; staff who print passes read it.
export const savePrincipalSignatureFn = adminCall(savePrincipalSignature);
export const removePrincipalSignatureFn = adminCall(removePrincipalSignature);
export const getPrincipalSignatureFn = staffCall(getPrincipalSignature);
```

In `functions/src/handlers/tempPassRequests.js`, import `SIGNATURE_DOC` from `./principalSignature.js` and `usableSignature` from `../../shared/principalSignature.js`. In `getApprovedTempPasses`, read the document with the others:

```js
  const [section, principal, signed, found] = await Promise.all([
    currentSection(db, input.sectionId, schoolYear), requirePrincipal(db), db.doc(SIGNATURE_DOC).get(), readAll(db, ids.map((id) => requestsOf(db).doc(id))),
  ]);
```

and replace its last line:

```js
  // The signature leaves the server only with a pass to print it on.
  return { passes, skipped, ...principal, signature: passes.length ? usableSignature(signed.data(), principal.principalName) : null };
```

- [ ] **Step 8: Run the emulator tests again, then `npm --prefix functions test`.** Expected: PASS. If an existing test compares the whole answer of `getApprovedTempPasses`, add `signature: null` to what it expects; change nothing else.

- [ ] **Step 9: Commit**

```bash
git add shared/principalSignature.js shared/principalSignature.test.js functions/src functions/index.js functions/test tests/rules/tempPasses.test.js
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(functions): keep the principal's signature for temporary passes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Draw the new card in both apps

**Files:**
- Create: `shared/passFont/index.js`, `shared/passFont/passFont.test.js`, `shared/passFont/poppins-400.woff2`, `shared/passFont/poppins-600.woff2`, `shared/passFont/poppins-700.woff2`, `shared/passFont/OFL.txt`
- Modify: `scripts/syncShared.mjs`, `shared/tempPassCard.js`, `src/lib/tempPass.js`, `src/components/TempPassPrintable.jsx`, `src/pages/tempPassPrintLayout.js`, `parent/src/lib/passCanvas.js`
- Test: `shared/tempPassCard.test.js`, `src/lib/tempPass.test.js`, `src/components/TempPassPrintable.test.js` and its snapshot, `parent/src/lib/passCanvas.test.js`

**Interfaces:**
- Produces: `passCardShapes({ name, sectionLine, principalName, principalTitle, hasPhoto, hasSignature })`, `fitFontSize(text, maxWidth, fontSize, minRatio = 0.45) → number` (replaces `fitText`), `PASS_FONT`, `FONT_STACKS` (`{ plain, pass }`). `CARD`, `CARD_MM`, `PAGE_MM`, `SLOTS_MM`, `PASSES_PER_SHEET`, `PASS_QR_OPTIONS`, `chunkSheets` and `passSectionLine` keep their names.
- Produces: `loadPassFont() → Promise<void>` from `shared/passFont/index.js`, rejecting when the font cannot be loaded.
- Produces: `TempPassCard` and `TempPassSheets` take `signatureSrc` (a data URL or `''`) and no `lrn`; `drawCard(ctx, pass, images)` takes `pass.hasSignature` and `images.signature`.

- [ ] **Step 1: Add the font files.** The user approves this download with the plan: three files of about 8 KB each and their license, from the open-source Fontsource package on jsDelivr. Download nothing else.

```bash
mkdir -p shared/passFont
BASE=https://cdn.jsdelivr.net/npm/@fontsource/poppins@5.3.0
for w in 400 600 700; do curl -4 -fsS "$BASE/files/poppins-latin-$w-normal.woff2" -o "shared/passFont/poppins-$w.woff2"; done
curl -4 -fsS "$BASE/LICENSE" -o shared/passFont/OFL.txt
ls -l shared/passFont; head -c 4 shared/passFont/poppins-700.woff2; echo; head -5 shared/passFont/OFL.txt
```

Expected: 7,884, 8,000 and 7,816 bytes; the first four characters are `wOF2`; the license is the SIL Open Font License for Poppins. Stop if any of these differ.

- [ ] **Step 2: Write the failing tests.** Create `shared/passFont/passFont.test.js`:

```js
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PASS_FONT } from '../tempPassCard.js';

let loadPassFont;
beforeEach(async () => { vi.resetModules(); ({ loadPassFont } = await import('./index.js')); });

const setup = (load = async (face) => face) => {
  const made = [];
  class Face { constructor(family, source, options) { Object.assign(this, { family, source, ...options }); made.push(this); } load() { return load(this); } }
  return { Face, made, fonts: { add: vi.fn() } };
};

describe('loadPassFont', () => {
  it('adds the three weights under the private name, once', async () => {
    const deps = setup();
    await Promise.all([loadPassFont(deps), loadPassFont(deps)]);
    await loadPassFont(deps);
    expect(deps.made.map((f) => [f.family, f.weight])).toEqual([[PASS_FONT, '400'], [PASS_FONT, '600'], [PASS_FONT, '700']]);
    expect(deps.fonts.add).toHaveBeenCalledTimes(3);
  });
  it('fails when a file cannot be loaded, adds nothing, and can be tried again', async () => {
    const broken = setup(async (face) => { if (face.weight === '600') throw new Error('offline'); return face; });
    await expect(loadPassFont(broken)).rejects.toThrow('offline');
    expect(broken.fonts.add).not.toHaveBeenCalled();
    const working = setup();
    await loadPassFont(working);
    expect(working.fonts.add).toHaveBeenCalledTimes(3);
  });
  it('gives up after the time limit', async () => {
    await expect(loadPassFont({ ...setup(() => new Promise(() => {})), timeoutMs: 5 })).rejects.toThrow('did not load in time');
  });
});

it('keeps the license beside the font files', () => {
  expect(readFileSync(new URL('./OFL.txt', import.meta.url), 'utf8')).toContain('SIL OPEN FONT LICENSE');
});
```

Replace `shared/tempPassCard.test.js` with:

```js
import { describe, expect, it } from 'vitest';
import { CARD, CARD_MM, PAGE_MM, PASSES_PER_SHEET, PASS_QR_OPTIONS, SLOTS_MM, fitFontSize, passCardShapes } from './tempPassCard.js';

const pass = { name: 'CRUZ, JUAN D.', sectionLine: 'GRADE 11 – RIZAL · STEM', lrn: '123456789012', principalName: 'Maria Santos', principalTitle: 'Principal IV', hasPhoto: true, hasSignature: true };
const images = (shapes) => shapes.filter((s) => s.type === 'image').map((s) => s.image);
const texts = (shapes) => shapes.filter((s) => s.type === 'text').map((s) => s.text);
const mm = (units) => (units * CARD_MM.width) / CARD.width;

describe('page positions', () => {
  it('places four cards two by two, centred across A4 with 8 mm above', () => {
    expect(SLOTS_MM).toHaveLength(PASSES_PER_SHEET);
    expect(SLOTS_MM[0].x).toBeCloseTo(23.7, 6);
    expect(SLOTS_MM[0].y).toBe(8);
    expect(SLOTS_MM[1].x).toBeCloseTo(107, 6);
    expect(SLOTS_MM[2].y).toBeCloseTo(146.8, 6);
    const last = SLOTS_MM[3];
    expect(PAGE_MM.width - last.x - CARD_MM.width).toBeCloseTo(23.7, 6);
    expect(last.y + CARD_MM.height).toBeLessThan(PAGE_MM.height - 8);
  });
  it('keeps the artwork’s proportions', () => {
    expect(CARD_MM.width / CARD_MM.height).toBeCloseTo(CARD.width / CARD.height, 3);
  });
});

describe('passCardShapes', () => {
  it('starts with the card background and holds the learner and the principal, in capitals', () => {
    const shapes = passCardShapes(pass);
    expect(shapes[0]).toMatchObject({ type: 'rect', width: CARD.width, height: CARD.height });
    expect(texts(shapes)).toEqual(expect.arrayContaining(['BUKIDNON NATIONAL', 'HIGH SCHOOL', 'CRUZ, JUAN D.', 'GRADE 11 – RIZAL · STEM', 'STUDENT’S TEMPORARY QR CODE:', 'MARIA SANTOS', 'PRINCIPAL IV']));
    expect(texts(shapes).filter((t) => t === 'TEMPORARY ID PASS')).toHaveLength(2);
  });
  it('never shows the LRN', () => { expect(JSON.stringify(passCardShapes(pass))).not.toContain('123456789012'); });
  it('draws the photo as a square of about 40 mm in the middle', () => {
    const photo = passCardShapes(pass).find((s) => s.image === 'photo');
    expect(photo.width).toBe(photo.height);
    expect(mm(photo.width)).toBeCloseTo(40.5, 0);
    expect(photo.x + photo.width / 2).toBe(CARD.width / 2);
  });
  it('swaps the photo for a frame to attach one', () => {
    const shapes = passCardShapes({ ...pass, hasPhoto: false });
    expect(images(shapes)).toEqual(['logo', 'qr', 'signature']);
    expect(texts(shapes)).toEqual(expect.arrayContaining(['Attach photo', '1.5 × 1.5 in']));
    const photo = passCardShapes(pass).find((s) => s.image === 'photo');
    expect(shapes.find((s) => s.dash)).toMatchObject({ x: photo.x, y: photo.y, width: photo.width, height: photo.height });
  });
  it('draws the QR inside its frame, with two modules of white around the code', () => {
    const shapes = passCardShapes(pass);
    const qr = shapes.find((s) => s.image === 'qr');
    const frame = shapes.find((s) => s.type === 'rect' && s.stroke === '#000000');
    expect(shapes.indexOf(qr)).toBeGreaterThan(shapes.indexOf(frame));
    expect(qr.x).toBe(frame.x + frame.strokeWidth / 2);
    expect(qr.width).toBe(frame.width - frame.strokeWidth);
    expect(PASS_QR_OPTIONS.margin).toBe(2);
    expect(mm(frame.width + frame.strokeWidth)).toBeCloseTo(31.4, 1);
  });
  it('rests the signature above the title, and leaves the space empty without one', () => {
    const shapes = passCardShapes(pass);
    const signature = shapes.find((s) => s.image === 'signature');
    const title = shapes.find((s) => s.text === 'PRINCIPAL IV');
    expect(signature).toMatchObject({ width: 440, height: 240, fit: 'bottom' });
    expect(signature.y + signature.height).toBeLessThanOrEqual(title.y - title.fontSize * 0.7);
    const without = passCardShapes({ ...pass, hasSignature: false });
    expect(images(without)).toEqual(['logo', 'photo', 'qr']);
    expect(without).toEqual(shapes.filter((s) => s !== signature));
  });
  it('keeps every text box on the card', () => {
    for (const s of passCardShapes({ ...pass, hasPhoto: false }).filter((x) => x.type === 'text' && x.maxWidth && !x.rotate)) {
      const left = s.anchor === 'middle' ? s.x - s.maxWidth / 2 : s.x;
      expect(left).toBeGreaterThanOrEqual(20);
      expect(left + s.maxWidth).toBeLessThanOrEqual(CARD.width - 20);
    }
  });
});

describe('fitFontSize', () => {
  it('keeps the size when the text fits', () => {
    expect(fitFontSize('JUAN', 1060, 104)).toBe(104);
    expect(fitFontSize('', 1060, 104)).toBe(104);
  });
  it('shrinks a long text, but not below the smallest size', () => {
    expect(fitFontSize('X'.repeat(20), 1060, 104)).toBeCloseTo(1060 / (20 * 0.72), 6);
    expect(fitFontSize('X'.repeat(80), 1060, 104)).toBeCloseTo(104 * 0.45, 6);
  });
});
```

In `src/lib/tempPass.test.js`, delete the `describe('fitText')` block and `fitText` from the import.

In `src/components/TempPassPrintable.test.js`: import `CARD_MM` from `../../shared/tempPassCard.js`; replace `props` with

```js
const props = {
  name: 'CRUZ, JUAN D.', sectionLine: 'GRADE 11 – RIZAL · STEM',
  photoSrc: 'data:image/jpeg;base64,AAAA', qrSrc: 'data:image/png;base64,BBBB', signatureSrc: 'data:image/png;base64,CCCC',
  principalName: 'Maria Santos', principalTitle: 'Principal IV',
};
```

and `describe('temporary pass card')` with

```js
describe('temporary pass card', () => {
  const html = (over) => renderToStaticMarkup(h(TempPassCard, { ...props, ...over }));
  it('prints the learner, the principal and the note', () => {
    const card = html();
    expect(card).toContain('viewBox="0 0 1176 2000"');
    expect(card).toContain('aria-label="Temporary ID pass for CRUZ, JUAN D."');
    for (const text of ['CRUZ, JUAN D.', 'GRADE 11 – RIZAL · STEM', 'MARIA SANTOS', 'PRINCIPAL IV', 'STUDENT’S TEMPORARY QR CODE:']) expect(card).toContain(`>${text}<`);
    expect(card).toContain('Note: This temporary ID pass is issued only');
    expect(card).not.toContain('LRN');
  });
  it('fills the photo area and stands the signature on the foot of its space', () => {
    expect(html()).toMatch(/<image href="data:image\/jpeg;base64,AAAA"[^>]*preserveAspectRatio="xMidYMid slice"/);
    expect(html()).toMatch(/<image href="data:image\/png;base64,CCCC"[^>]*preserveAspectRatio="xMidYMax meet"/);
    expect(html()).toContain('href="data:image/png;base64,BBBB"');
  });
  it('leaves the signature space empty when there is none', () => {
    for (const signatureSrc of ['', null, undefined]) expect(html({ signatureSrc }).match(/<image /g)).toHaveLength(3);
  });
  it('draws a dashed frame to attach a photo when the learner has none', () => {
    const card = html({ photoSrc: null });
    expect(card).toContain('stroke-dasharray="18 14"');
    expect(card).toContain('>Attach photo<');
    expect(card).not.toContain('xMidYMid slice');
  });
  it('uses the pass font with Arial behind it', () => {
    expect(html()).toMatch(/<text[^>]*font-family="&quot;SMARTA Pass&quot;, Arial, Helvetica, sans-serif"[^>]*>CRUZ, JUAN D\.<\/text>/);
  });
  it('gives each card its own gradients, so hiding one card never empties another', () => {
    const sheet = renderToStaticMarkup(h(TempPassSheets, { passes: [pass(1), pass(2)] }));
    const ids = [...sheet.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) { expect(id).toMatch(/^[\w-]+$/); expect(sheet).toContain(`fill="url(#${id})"`); }
  });
});
```

In its print-styles test replace the two `85mm` expectations:

```js
    expect(CARD_MM).toEqual({ width: 79.3, height: 134.8 });
    expect(TEMP_PASS_PRINT_STYLES).toContain('grid-template-columns: repeat(2, 79.3mm)');
    expect(TEMP_PASS_PRINT_STYLES).toMatch(/width: 79\.3mm;\s*height: 134\.8mm/);
```

In `describe('card artwork')` replace the comment above it with `// Any change here changes the printed card in both apps.` and add `it('without a signature', () => { expect(card({ signatureSrc: '' })).toMatchSnapshot(); });`.

In `parent/src/lib/passCanvas.test.js`: import `textFit` instead of `textPlan`; add `hasSignature: true` to `pass` and `signature: picture('signature', 900, 300)` to `images`; replace `fakeContext` with

```js
// Records every call; text is 10 units wide per character.
function fakeContext() {
  const calls = [];
  const answers = {
    measureText: (text) => ({ width: text.length * 10 }),
    createLinearGradient: (...args) => { calls.push(['createLinearGradient', ...args]); return { addColorStop: (...stop) => calls.push(['addColorStop', ...stop]) }; },
  };
  const ctx = new Proxy({ calls }, {
    get: (target, key) => (key in target ? target[key] : answers[key] ?? ((...args) => { calls.push([key, ...args]); })),
    set: (target, key, value) => { calls.push(['set', key, value]); return true; },
  });
  return { ctx, calls, of: (name) => calls.filter(([key]) => key === name) };
}
```

replace `describe('textPlan')` with

```js
describe('textFit', () => {
  it('leaves a fitting text alone and starts centred text half its width back', () => {
    expect(textFit(40, { maxWidth: 100 })).toEqual({ scale: 1, start: 0 });
    expect(textFit(40, { anchor: 'middle' })).toEqual({ scale: 1, start: -20 });
  });
  it('squeezes only a text that runs wider than its box', () => {
    expect(textFit(40, { maxWidth: 20, anchor: 'middle' })).toEqual({ scale: 0.5, start: -10 });
  });
  it('gives a pinned text exactly its width', () => { expect(textFit(40, { maxWidth: 80, pinned: true }).scale).toBe(2); });
  it('handles an empty text', () => { expect(textFit(0, { maxWidth: 20, pinned: true, anchor: 'middle' })).toEqual({ scale: 1, start: 0 }); });
});
```

and the first and third tests in `describe('drawCard')` with

```js
  it('draws the seal, the photo cropped to a square, the QR and the whole signature', () => {
    const { ctx, of } = fakeContext();
    drawCard(ctx, pass, images);
    const drawn = Object.fromEntries(of('drawImage').map(([, img, ...box]) => [img.name, box.map((n) => Math.round(n * 1000) / 1000)]));
    expect(Object.keys(drawn)).toEqual(['logo', 'photo', 'qr', 'signature']);
    expect(drawn.photo).toEqual([100, 0, 600, 600, 288, 496, 600, 600]);
    // 900 × 300 in 440 × 240: full width, standing on the foot of the space.
    expect(drawn.signature).toEqual([0, 0, 900, 300, 622, 1564.333, 440, 146.667]);
  });
  it('fills with gradients', () => {
    const { ctx, of } = fakeContext();
    drawCard(ctx, pass, images);
    expect(of('createLinearGradient')).toHaveLength(2);
    expect(of('addColorStop')).toHaveLength(5);
  });
  it('draws a dashed frame without a photo and nothing without a signature', () => {
    const { ctx, of } = fakeContext();
    drawCard(ctx, { ...pass, hasPhoto: false, hasSignature: false }, { ...images, photo: null, signature: null });
    expect(of('drawImage').map(([, img]) => img.name)).toEqual(['logo', 'qr']);
    expect(of('setLineDash')).toContainEqual(['setLineDash', [18, 14]]);
    expect(of('fillText').map(([, text]) => text)).toContain('Attach photo');
  });
```

- [ ] **Step 3: Run them** — `npx vitest run shared src/lib/tempPass.test.js src/components/TempPassPrintable.test.js` and `(cd parent && npx vitest run src/lib/passCanvas.test.js)`. Expected: FAIL.

- [ ] **Step 4: Create `shared/passFont/index.js`** and keep the folder out of the functions package.

```js
// Poppins for the temporary pass, bundled with both apps so every device prints the same card.
// Browser only: scripts/syncShared.mjs leaves this folder out of the functions.
import { PASS_FONT } from '../tempPassCard.js';
import regular from './poppins-400.woff2?url';
import semibold from './poppins-600.woff2?url';
import bold from './poppins-700.woff2?url';

const FILES = [['400', regular], ['600', semibold], ['700', bold]];
let loading = null;

async function load({ Face = globalThis.FontFace, fonts = globalThis.document?.fonts, timeoutMs = 20000 }) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The pass font did not load in time.')), timeoutMs); });
  try {
    const faces = await Promise.race([late, Promise.all(FILES.map(([weight, url]) => new Face(PASS_FONT, `url("${url}") format("woff2")`, { weight }).load()))]);
    faces.forEach((face) => fonts.add(face));
  } finally { clearTimeout(timer); }
}

// Resolves once the card can be drawn. Loaded once; a failure is reported and the next call tries again.
export function loadPassFont(deps = {}) {
  loading ??= load(deps).catch((error) => { loading = null; throw error; });
  return loading;
}
```

In `scripts/syncShared.mjs` replace the `browserOnly` line and its comment:

```js
// Browser-only folders (the appearance setting, the pass font); functions never import them.
const browserOnly = (p) => ['theme', 'passFont'].includes(relative(join(root, 'shared'), p).split(sep)[0]);
```

- [ ] **Step 5: Replace `shared/tempPassCard.js`** with exactly this. Its positions were checked against the reference while this plan was written.

```js
// The temporary ID pass as an ordered list of shapes (specs 2026-12-10). SIMS draws it as SVG and the
// Parent App on a canvas, so a pass printed by an adviser is the same card as one printed at the office.
// Positions are read from docs/superpowers/specs/assets/2026-12-10-temp-pass-layout-reference.png.
export const CARD = { width: 1176, height: 2000 };
export const CARD_MM = { width: 79.3, height: 134.8 };
export const PAGE_MM = { width: 210, height: 297 };
export const PASSES_PER_SHEET = 4;
const GAP_MM = 4;
const TOP_MM = 8;
const LEFT_MM = (PAGE_MM.width - 2 * CARD_MM.width - GAP_MM) / 2;
// The top-left corner of each card on an A4 page: the same places as TEMP_PASS_PRINT_STYLES in SIMS.
export const SLOTS_MM = [0, 1, 2, 3].map((i) => ({
  x: LEFT_MM + (i % 2) * (CARD_MM.width + GAP_MM), y: TOP_MM + Math.floor(i / 2) * (CARD_MM.height + GAP_MM),
}));
// Two modules of white around the code: the card draws a black frame, and scanners need the gap.
export const PASS_QR_OPTIONS = { errorCorrectionLevel: 'M', margin: 2, width: 420 };

// Poppins, loaded by shared/passFont under a private name so it never replaces an installed copy.
export const PASS_FONT = 'SMARTA Pass';
export const FONT_STACKS = { plain: 'Arial, Helvetica, sans-serif', pass: `"${PASS_FONT}", Arial, Helvetica, sans-serif` };

const INK = '#0A0A0A';
const TEAL = '#016F78';
const LIGHT_TEAL = '#16959C';
const GRAY = '#9C9C9C';
const NOTE = [
  'Note: This temporary ID pass is issued only',
  'to students without an official ID card and',
  'expires once the official ID is issued.',
];
const CENTER = CARD.width / 2;
const PHOTO = { x: 288, y: 496, width: 600, height: 600 };
const QR = { x: 48, y: 1518, width: 454, height: 454 };
const SIGNATURE = { x: 622, y: 1471, width: 440, height: 240 };
const across = (stops) => ({ from: [0, 0], to: [CARD.width, 0], stops });

// The font size at which a text should fit its box, judging Poppins capitals at 0.72 em each, and never
// under minRatio of the wanted size. The renderers measure the real glyphs and squeeze any that still run wider.
export function fitFontSize(text, maxWidth, fontSize, minRatio = 0.45) {
  const length = String(text ?? '').length;
  return length ? Math.min(fontSize, Math.max(fontSize * minRatio, maxWidth / (length * 0.72))) : fontSize;
}

export function chunkSheets(items) {
  const sheets = [];
  for (let i = 0; i < items.length; i += PASSES_PER_SHEET) sheets.push(items.slice(i, i + PASSES_PER_SHEET));
  return sheets;
}

export const passSectionLine = (section) =>
  `GRADE ${section.gradeLevel} – ${section.name}${section.strand ? ` · ${section.strand}` : ''}`.toUpperCase();

const fitted = (x, y, text, maxWidth, fontSize, fontWeight, fill) => ({
  type: 'text', text, x, y, anchor: 'middle', font: 'pass', fontSize: fitFontSize(text, maxWidth, fontSize), fontWeight, fill, maxWidth,
});
const side = (x, y, rotate) => ({ type: 'text', text: 'TEMPORARY ID PASS', x, y, rotate, fontSize: 49, fill: GRAY, maxWidth: 488, pinned: true });
const rule = (x, y) => ({ type: 'rect', x, y, width: 6, height: 55, fill: GRAY });

// In drawing order. `fill` is a color or a gradient { from, to, stops }. A text with maxWidth must stay within
// it: exactly that width when `pinned`, otherwise squeezed only if the real glyphs run wider. An image with
// fit 'bottom' keeps its proportions and rests on the foot of its box; the photo fills its box.
export function passCardShapes({ name, sectionLine, principalName, principalTitle, hasPhoto, hasSignature }) {
  return [
    { type: 'rect', width: CARD.width, height: CARD.height, fill: '#FDFDFD' },
    { type: 'path', d: 'M0 1010L750 1760H330L0 1430Z', fill: '#F6F6F6' },
    { type: 'path', d: 'M700 1092L1176 1568V1180L900 904Z', fill: '#F6F6F6' },
    // Header: the dark field, the lighter sweep over it, and the lower band.
    { type: 'path', d: 'M0 0H1176V167C783 362 392 428 0 379Z', fill: across([[0, '#035D63'], [0.5, '#026A70'], [1, TEAL]]) },
    { type: 'path', d: 'M0 0H1176V42C780 181 390 211 0 119Z', fill: across([[0, '#147579'], [1, '#158F95']]) },
    { type: 'path', d: 'M428 404C700 379 937 318 1176 204V307C937 387 700 418 428 404Z', fill: TEAL },
    { type: 'image', image: 'logo', x: 48, y: 83, width: 210, height: 210 },
    { type: 'rect', x: 272, y: 95, width: 6, height: 190, fill: '#FFFFFF' },
    { type: 'text', text: 'BUKIDNON NATIONAL', x: 310, y: 180, font: 'pass', fontSize: 70, fontWeight: '600', fill: '#FFFFFF', maxWidth: 800 },
    { type: 'text', text: 'HIGH SCHOOL', x: 310, y: 247, font: 'pass', fontSize: 70, fontWeight: '600', fill: '#FFFFFF', maxWidth: 800 },
    // TEMPORARY ID PASS reads up the left of the photo and down the right.
    rule(231.5, 484), side(252, 1040, -90), rule(231.5, 1053),
    rule(938.5, 484), side(924, 552, 90), rule(938.5, 1053),
    ...(hasPhoto ? [{ type: 'image', image: 'photo', ...PHOTO }] : [
      { type: 'rect', ...PHOTO, fill: '#FFFFFF', stroke: '#555555', strokeWidth: 4, dash: [18, 14] },
      { type: 'text', text: 'Attach photo', x: CENTER, y: 790, anchor: 'middle', fontSize: 44, fill: '#555555' },
      { type: 'text', text: '1.5 × 1.5 in', x: CENTER, y: 842, anchor: 'middle', fontSize: 36, fill: '#555555' },
    ]),
    fitted(CENTER, 1243, name, 1060, 104, '700', TEAL),
    fitted(CENTER, 1308, sectionLine, 1060, 44, '700', TEAL),
    // Footer: a white wave with a thin gray edge, two light slivers and the teal field.
    { type: 'path', d: 'M0 1706C392 1706 783 1838 1176 1751V2000H0Z', fill: '#E1E1E1' },
    { type: 'path', d: 'M0 1708C392 1708 783 1840 1176 1753V2000H0Z', fill: '#FFFFFF' },
    { type: 'path', d: 'M0 1745C60 1737 110 1733 160 1732V1764C100 1766 50 1773 0 1783Z', fill: LIGHT_TEAL },
    { type: 'path', d: 'M1136 1794L1176 1787V1794Z', fill: LIGHT_TEAL },
    { type: 'path', d: 'M0 1816C392 1739 783 1830 1176 1828V2000H0Z', fill: TEAL },
    { type: 'text', text: 'STUDENT’S TEMPORARY QR CODE:', x: 27, y: 1501, font: 'pass', fontSize: 30, fontWeight: '600', fill: INK, maxWidth: 514 },
    { type: 'rect', x: 45, y: 1515, width: 460, height: 460, fill: '#FFFFFF', stroke: '#000000', strokeWidth: 6 },
    { type: 'image', image: 'qr', ...QR },
    // Without a signature the space above the name stays free to sign by hand.
    ...(hasSignature ? [{ type: 'image', image: 'signature', fit: 'bottom', ...SIGNATURE }] : []),
    fitted(842, 1696, String(principalName ?? '').toUpperCase(), 580, 64, '700', INK),
    fitted(842, 1739, String(principalTitle ?? '').toUpperCase(), 580, 35, '400', INK),
    ...NOTE.map((text, i) => ({ type: 'text', text, x: 532, y: 1885 + i * 33, fontSize: 29, fontWeight: '700', fill: '#FFFFFF', maxWidth: 616 })),
  ];
}
```

In `src/lib/tempPass.js`, drop `fitText` from the re-export.

- [ ] **Step 6: Draw it in SIMS.** In `src/components/TempPassPrintable.jsx` import `useId` from `react` and `FONT_STACKS` from the shared card, keep `BoundedText`, and replace `Shape` and `TempPassCard`:

```jsx
const RATIO = { photo: 'xMidYMid slice', signature: 'xMidYMax meet' };

function Shape({ shape, images, gradientId }) {
  const { type, x, y, width, height } = shape;
  if (type === 'image') return <image href={images[shape.image]} {...{ x, y, width, height }} preserveAspectRatio={RATIO[shape.image]} />;
  if (type === 'text') {
    const at = shape.rotate ? { transform: `translate(${x} ${y}) rotate(${shape.rotate})` } : { x, y };
    return (
      <BoundedText {...at} textAnchor={shape.anchor} fontFamily={FONT_STACKS[shape.font ?? 'plain']} fontSize={shape.fontSize} fontWeight={shape.fontWeight}
        fill={shape.fill} maxWidth={shape.maxWidth} pinned={shape.pinned}>{shape.text}</BoundedText>
    );
  }
  const gradient = shape.fill.stops ? shape.fill : null;
  const fill = gradient ? `url(#${gradientId})` : shape.fill;
  return (
    <>
      {gradient && (
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={gradient.from[0]} y1={gradient.from[1]} x2={gradient.to[0]} y2={gradient.to[1]}>
          {gradient.stops.map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />)}
        </linearGradient>
      )}
      {type === 'path' ? <path d={shape.d} fill={fill} />
        : <rect {...{ x, y, width, height, fill }} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeDasharray={shape.dash?.join(' ')} />}
    </>
  );
}

export function TempPassCard({ name, sectionLine, photoSrc, qrSrc, signatureSrc, principalName, principalTitle }) {
  const id = useId().replace(/[^\w-]/g, '');
  const images = { logo: logoUrl, photo: photoSrc, qr: qrSrc, signature: signatureSrc };
  return (
    <svg className="temp-pass-card" viewBox={`0 0 ${CARD.width} ${CARD.height}`} role="img" aria-label={`Temporary ID pass for ${name}`}
      xmlns="http://www.w3.org/2000/svg">
      {passCardShapes({ name, sectionLine, principalName, principalTitle, hasPhoto: !!photoSrc, hasSignature: !!signatureSrc })
        .map((shape, i) => <Shape key={i} shape={shape} images={images} gradientId={`pass${id}-${i}`} />)}
    </svg>
  );
}
```

In `TempPassSheets` replace `lrn` with `signatureSrc` in the comment, the destructuring and the passed props. In `src/pages/tempPassPrintLayout.js` change both `85mm` to `79.3mm` and the comment to:

```js
// Temporary ID passes print at 79.3 × 134.8 mm (CARD_MM in shared/tempPassCard.js), two across and two
// down on A4: 162.6 × 273.6 mm with the gaps, inside the 194 × 281 mm printable area, so a sheet never
// spills onto a second page.
```

- [ ] **Step 7: Draw it in the Parent App.** In `parent/src/lib/passCanvas.js` import `FONT_STACKS`, delete `FONT`, and replace `textPlan`, `drawText`, `drawRect`, `drawPicture` and `drawCard`:

```js
// Follows SVG's textLength: a pinned text is exactly its box's width, any other is squeezed only when wider.
export function textFit(width, { anchor, maxWidth, pinned }) {
  const scale = maxWidth && width > 0 && (pinned || width > maxWidth) ? maxWidth / width : 1;
  return { scale, start: anchor === 'middle' && width > 0 ? -(width * scale) / 2 : 0 };
}

function drawText(ctx, shape) {
  ctx.save();
  ctx.font = `${shape.fontWeight || '400'} ${shape.fontSize}px ${FONT_STACKS[shape.font ?? 'plain']}`;
  ctx.fontKerning = 'normal'; // SVG kerns text fully, so unpinned names must not come out wider here
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = shape.fill;
  const { scale, start } = textFit(ctx.measureText(shape.text).width, shape);
  ctx.translate(shape.x, shape.y);
  if (shape.rotate) ctx.rotate((shape.rotate * Math.PI) / 180);
  ctx.translate(start, 0);
  ctx.scale(scale, 1);
  ctx.fillText(shape.text, 0, 0);
  ctx.restore();
}

function paint(ctx, fill) {
  if (!fill.stops) return fill;
  const gradient = ctx.createLinearGradient(...fill.from, ...fill.to);
  for (const [offset, color] of fill.stops) gradient.addColorStop(offset, color);
  return gradient;
}

function drawRect(ctx, { x = 0, y = 0, width, height, fill, stroke, strokeWidth, dash }) {
  ctx.fillStyle = paint(ctx, fill);
  ctx.fillRect(x, y, width, height);
  if (!stroke) return;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
  ctx.setLineDash(dash || []);
  ctx.strokeRect(x, y, width, height);
  ctx.setLineDash([]);
}

// Fills the box from the middle of the picture ("slice" in SVG); with fit 'bottom' the whole picture stands
// on the foot of the box ("xMidYMax meet").
function drawPicture(ctx, picture, { x, y, width, height, fit }) {
  const w = picture.naturalWidth || picture.width;
  const h = picture.naturalHeight || picture.height;
  if (fit === 'bottom') {
    const scale = Math.min(width / w, height / h);
    ctx.drawImage(picture, 0, 0, w, h, x + (width - w * scale) / 2, y + height - h * scale, w * scale, h * scale);
    return;
  }
  const side = Math.min(w / width, h / height);
  ctx.drawImage(picture, (w - width * side) / 2, (h - height * side) / 2, width * side, height * side, x, y, width, height);
}

// images: { logo, photo, qr, signature } as loaded pictures or canvases; photo only when pass.hasPhoto,
// signature only when pass.hasSignature.
export function drawCard(ctx, pass, images) {
  for (const shape of passCardShapes(pass)) {
    if (shape.type === 'rect') drawRect(ctx, shape);
    else if (shape.type === 'path') { ctx.fillStyle = paint(ctx, shape.fill); ctx.fill(new Path2D(shape.d)); }
    else if (shape.type === 'image') drawPicture(ctx, images[shape.image], shape);
    else drawText(ctx, shape);
  }
}
```

- [ ] **Step 8: Run the Step 3 tests**, the root command with `-u` once to replace the card snapshot, then again without it. Expected: PASS. Read the snapshot: it must hold the new texts, no `LRN`, and two gradients per card. Run `node scripts/syncShared.mjs && ls functions/shared`; expected: no `passFont`. Then `npm test` and `npm --prefix parent test`. Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add shared scripts/syncShared.mjs src parent/src
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat: draw temporary passes in the new school design

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Upload the signature in SIMS Settings

**Files:**
- Create: `src/data/principalSignature.js`, `src/data/principalSignature.test.js`, `src/lib/signatureImage.js`, `src/lib/signatureImage.test.js`, `src/components/PrincipalSignatureCard.jsx`, `src/components/PrincipalSignatureCard.test.js`
- Modify: `src/pages/SettingsPage.jsx`, `src/pages/SettingsPage.test.js`

**Interfaces:**
- Consumes: Task 1's callables and `shared/principalSignature.js`; `decodeImage`, `imageSize` from `shared/photoCanvas.js`.
- Produces: `getPrincipalSignature(principalName) → { status, contentBase64 }`, `savePrincipalSignature(contentBase64, principalName)`, `removePrincipalSignature()` from `src/data/principalSignature.js`.

- [ ] **Step 1: Write the failing tests.** `src/data/principalSignature.test.js`:

```js
import { expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => []);
vi.mock('../firebase.js', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: (_functions, name) => async (data) => { sent.push([name, data]); return { data: { from: name } }; } }));

import { getPrincipalSignature, removePrincipalSignature, savePrincipalSignature } from './principalSignature.js';

it('names the principal on screen when reading and saving', async () => {
  await expect(getPrincipalSignature('Maria Santos')).resolves.toEqual({ from: 'getPrincipalSignatureFn' });
  await savePrincipalSignature('QUJD', 'Maria Santos');
  await removePrincipalSignature();
  expect(sent).toEqual([
    ['getPrincipalSignatureFn', { principalName: 'Maria Santos' }],
    ['savePrincipalSignatureFn', { contentBase64: 'QUJD', principalName: 'Maria Santos' }],
    ['removePrincipalSignatureFn', {}],
  ]);
});
```

`src/lib/signatureImage.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { SIGNATURE_ADVICE, extractInk, signatureSize } from './signatureImage.js';

// A 300 × 100 picture: a made-up zigzag stroke on whatever paper is given.
const stroke = (x, y) => x >= 60 && x < 240 && Math.abs(y - 50 - (x % 40) / 4) < 3;
function picture(color) {
  const data = new Uint8ClampedArray(300 * 100 * 4);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 300; x++) data.set([...color(x, y), 255], (y * 300 + x) * 4);
  return { data, width: 300, height: 100 };
}
const gray = (n) => [n, n, n];
const shade = (x) => Math.round(235 - x * 0.35); // a shadow across the page

describe('extractInk', () => {
  it.each([
    ['white paper', (x, y) => (stroke(x, y) ? gray(20) : gray(255))],
    ['shaded paper', (x, y) => (stroke(x, y) ? gray(30) : gray(shade(x)))],
    ['blue ink', (x, y) => (stroke(x, y) ? [30, 50, 160] : [240, 240, 238])],
  ])('keeps only the ink, in black, trimmed to the signature: %s', (_, color) => {
    const { data, width, height } = extractInk(picture(color));
    expect([width, height]).toEqual([188, 23]);
    expect([...data.slice(0, 4)]).toEqual([0, 0, 0, 0]); // paper is gone
    let colored = 0;
    let solid = 0;
    for (let i = 0; i < data.length; i += 4) { colored += data[i] + data[i + 1] + data[i + 2]; if (data[i + 3] === 255) solid += 1; }
    expect(colored).toBe(0);
    expect(solid).toBeGreaterThan(500);
  });
  it.each([
    ['blank paper', () => gray(250)], ['a shadow and no ink', (x) => gray(shade(x))], ['a dark picture', () => gray(40)],
    ['a picture that is half dark', (x) => (x < 150 ? gray(20) : gray(250))],
  ])('refuses %s', (_, color) => { expect(() => extractInk(picture(color))).toThrow(SIGNATURE_ADVICE); });
});

it('fits inside 1000 × 600 without enlarging', () => {
  expect(signatureSize({ width: 2000, height: 500 })).toEqual({ width: 1000, height: 250 });
  expect(signatureSize({ width: 300, height: 1200 })).toEqual({ width: 150, height: 600 });
  expect(signatureSize({ width: 188, height: 23 })).toEqual({ width: 188, height: 23 });
  expect(signatureSize({ width: 1000, height: 400 }, 0.5)).toEqual({ width: 500, height: 200 });
});
```

`src/components/PrincipalSignatureCard.test.js`:

```js
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../firebase.js', () => ({ functions: {} }));

import { SignaturePanel, readSignature, signatureError } from './PrincipalSignatureCard.jsx';

const html = (over) => renderToStaticMarkup(React.createElement(SignaturePanel, {
  current: { status: 'none', png: '' }, draft: '', name: 'Maria Santos', title: 'Principal IV', blocked: '', busy: '', error: '', notice: '', ...over,
}));
const button = (markup, label) => markup.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0];

describe('signature panel', () => {
  it('says what happens without a signature and offers Upload', () => {
    expect(html()).toContain('No signature uploaded. Passes print with a space to sign by hand.');
    expect(button(html(), 'Upload')).not.toContain('disabled');
    expect(button(html(), 'Remove')).toBeUndefined();
    expect(html()).toContain('accept="image/png,image/jpeg"');
    expect(html()).toContain('Upload this only with the principal’s permission. It prints on every temporary pass, including PDFs that advisers save.');
  });
  it('shows the current signature above the principal, with Replace and Remove', () => {
    const markup = html({ current: { status: 'ready', png: 'QUJD' } });
    expect(markup).toContain('src="data:image/png;base64,QUJD"');
    expect(markup).toContain('alt="Signature of Maria Santos"');
    expect(markup).toContain('MARIA SANTOS');
    expect(button(markup, 'Replace')).toBeDefined();
    expect(button(markup, 'Remove')).toBeDefined();
  });
  it('explains a signature that stopped printing', () => {
    const markup = html({ current: { status: 'name-changed', png: '' } });
    expect(markup).toContain('The principal’s name changed, so the old signature no longer prints. Upload the new principal’s signature.');
    expect(button(markup, 'Remove')).toBeDefined();
  });
  it('previews a new one before saving', () => {
    const markup = html({ current: { status: 'ready', png: 'QUJD' }, draft: 'REVG' });
    expect(markup).toContain('src="data:image/png;base64,REVG"');
    expect(markup).not.toContain('QUJD');
    expect(button(markup, 'Save signature')).toBeDefined();
    expect(button(markup, 'Cancel')).toBeDefined();
    expect(button(markup, 'Remove')).toBeUndefined();
  });
  it('waits for the principal’s name to be saved', () => {
    const blocked = 'Save the principal’s name first.';
    expect(html({ blocked })).toContain(blocked);
    expect(button(html({ blocked }), 'Upload')).toContain('disabled');
    expect(button(html({ blocked, draft: 'REVG' }), 'Save signature')).toContain('disabled');
  });
  it('shows loading and failure', () => {
    expect(html({ current: { status: 'loading', png: '' } })).toContain('Loading the signature…');
    expect(html({ current: { status: 'failed', png: '' } })).toContain('Could not load the signature. Reload the page to try again.');
  });
});

describe('reading and errors', () => {
  it('turns the answer into what the panel shows', async () => {
    const get = vi.fn(async () => ({ status: 'ready', contentBase64: 'QUJD' }));
    expect(await readSignature('Maria Santos', get)).toEqual({ status: 'ready', png: 'QUJD' });
    expect(get).toHaveBeenCalledWith('Maria Santos');
    expect(await readSignature('Maria Santos', async () => ({ status: 'none', contentBase64: null }))).toEqual({ status: 'none', png: '' });
    expect(await readSignature('Maria Santos', async () => { throw new Error('down'); })).toEqual({ status: 'failed', png: '' });
  });
  it('asks for nothing while there is no principal', async () => {
    const get = vi.fn();
    expect(await readSignature('', get)).toEqual({ status: 'none', png: '' });
    expect(get).not.toHaveBeenCalled();
  });
  it('passes on the server’s reasons and hides the rest', () => {
    expect(signatureError({ code: 'functions/invalid-argument', message: 'The signature must be a PNG image.' })).toBe('The signature must be a PNG image.');
    expect(signatureError({ code: 'functions/internal', message: 'secret' })).toBe('The signature could not be saved. Please try again.');
  });
});
```

In `src/pages/SettingsPage.test.js` add `vi.mock('../components/PrincipalSignatureCard.jsx', () => ({ default: (p) => `[signature ${JSON.stringify(p)}]` }));` and:

```js
  it('offers the principal’s signature for the saved name', () => {
    const html = renderToStaticMarkup(React.createElement(SettingsPage));
    expect(html).toContain('[signature');
    expect(html).toContain('&quot;nameChanged&quot;:false');
  });
```

- [ ] **Step 2: Run them** — `npx vitest run src/data/principalSignature.test.js src/lib/signatureImage.test.js src/components/PrincipalSignatureCard.test.js src/pages/SettingsPage.test.js`. Expected: FAIL.

- [ ] **Step 3: Create `src/data/principalSignature.js`**

```js
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';

const call = async (name, data) => (await httpsCallable(functions, name)(data)).data;

// The signature has no client access: these callables are the only way in or out
// (functions/src/handlers/principalSignature.js). principalName is the name on screen; the server refuses when
// it is no longer the saved one.
// { status: 'ready' | 'none' | 'name-changed', contentBase64: base64 | null }; staff who print passes.
export const getPrincipalSignature = (principalName) => call('getPrincipalSignatureFn', { principalName });
// Administrators only.
export const savePrincipalSignature = (contentBase64, principalName) => call('savePrincipalSignatureFn', { contentBase64, principalName });
export const removePrincipalSignature = () => call('removePrincipalSignatureFn', {});
```

- [ ] **Step 4: Create `src/lib/signatureImage.js`**

```js
import { decodeImage, imageSize } from '../../shared/photoCanvas.js';
import { SIGNATURE_MAX, SIGNATURE_MAX_BYTES } from '../../shared/principalSignature.js';

// Turns a picture of a signature into black ink on nothing, in the browser: the original file is never sent.
export const SIGNATURE_ADVICE = 'Use a clear photo of the signature on plain white paper.';
const WORK_SIDE = 1400;
const PAD = 4;
// How much darker than the paper around it a pixel must be: nothing below FAINT, full ink from SOLID.
const FAINT = 0.2;
const SOLID = 0.45;
const DARK = 100; // of 255: not white paper
const MAX_DARK = 0.4;
const MIN_INK = 0.0005;

// The paper's brightness on a coarse grid: the 90th percentile of each cell, which thin ink cannot reach.
function paperGrid(luma, width, height) {
  const cell = Math.max(8, Math.round(Math.min(width, height) / 6));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const values = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const counts = new Uint32Array(256);
    let total = 0;
    for (let y = r * cell; y < Math.min(height, (r + 1) * cell); y++) for (let x = c * cell; x < Math.min(width, (c + 1) * cell); x++) {
      counts[luma[y * width + x]] += 1; total += 1;
    }
    let level = 255;
    for (let above = counts[255]; level > 0 && above < total * 0.1; above += counts[level]) level -= 1;
    values[r * cols + c] = level;
  }
  return (x, y) => {
    const gx = Math.min(cols - 1, Math.max(0, x / cell - 0.5)); const gy = Math.min(rows - 1, Math.max(0, y / cell - 0.5));
    const c = Math.floor(gx); const r = Math.floor(gy);
    const c1 = Math.min(cols - 1, c + 1); const r1 = Math.min(rows - 1, r + 1);
    const fx = gx - c; const fy = gy - r;
    return (values[r * cols + c] * (1 - fx) + values[r * cols + c1] * fx) * (1 - fy)
      + (values[r1 * cols + c] * (1 - fx) + values[r1 * cols + c1] * fx) * fy;
  };
}

// pixels: RGBA as from getImageData, already on white. Returns { data, width, height }: black, trimmed to the ink.
export function extractInk({ data, width, height }) {
  const luma = new Uint8Array(width * height);
  for (let i = 0; i < luma.length; i++) luma[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
  const paper = paperGrid(luma, width, height);
  const alpha = new Uint8ClampedArray(width * height);
  let left = width; let top = height; let right = -1; let bottom = -1; let ink = 0; let dark = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const around = paper(x, y);
    if (luma[i] < DARK) dark += 1;
    const strength = around > 0 ? ((around - luma[i]) / around - FAINT) / (SOLID - FAINT) : 0;
    alpha[i] = Math.round(255 * Math.min(1, Math.max(0, strength)));
    if (alpha[i] < 128) continue;
    ink += 1;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (dark > luma.length * MAX_DARK || ink < luma.length * MIN_INK) throw new Error(SIGNATURE_ADVICE);
  left = Math.max(0, left - PAD); top = Math.max(0, top - PAD);
  right = Math.min(width - 1, right + PAD); bottom = Math.min(height - 1, bottom + PAD);
  const out = { width: right - left + 1, height: bottom - top + 1 };
  out.data = new Uint8ClampedArray(out.width * out.height * 4);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    out.data[(y * out.width + x) * 4 + 3] = alpha[(y + top) * width + x + left];
  }
  return out;
}

// The largest size inside both limits, never enlarged.
export function signatureSize({ width, height }, shrink = 1) {
  const scale = Math.min(1, SIGNATURE_MAX.width / width, SIGNATURE_MAX.height / height) * shrink;
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

function canvasOf({ width, height }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// The cleaned signature as base64 PNG without the data URL prefix.
export async function signatureFromFile(file) {
  let image;
  try { image = await decodeImage(file); } catch { throw new Error('That file could not be opened as a picture.'); }
  const size = imageSize(image);
  const scale = Math.min(1, WORK_SIDE / Math.max(size.width, size.height));
  const work = canvasOf({ width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) });
  const context = work.getContext('2d', { willReadFrequently: true });
  // See-through parts of a PNG count as paper.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, work.width, work.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, work.width, work.height);
  const ink = extractInk(context.getImageData(0, 0, work.width, work.height));
  const source = canvasOf(ink);
  source.getContext('2d').putImageData(new ImageData(ink.data, ink.width, ink.height), 0, 0);
  for (const shrink of [1, 0.75, 0.55, 0.4]) {
    const canvas = canvasOf(signatureSize(ink, shrink));
    const target = canvas.getContext('2d');
    target.imageSmoothingQuality = 'high';
    target.drawImage(source, 0, 0, canvas.width, canvas.height);
    const base64 = canvas.toDataURL('image/png').split(',')[1];
    if (base64.length * 0.75 <= SIGNATURE_MAX_BYTES) return base64;
  }
  throw new Error(SIGNATURE_ADVICE);
}
```

- [ ] **Step 5: Create `src/components/PrincipalSignatureCard.jsx`**

```jsx
import { useEffect, useRef, useState } from 'react';
import { signatureDataUrl } from '../../shared/principalSignature.js';
import { getPrincipalSignature, removePrincipalSignature, savePrincipalSignature } from '../data/principalSignature.js';
import { signatureFromFile } from '../lib/signatureImage.js';
import { T } from '../styles.js';
import { Btn, Card, Confirm } from './ui.jsx';

const NOTE = 'Upload this only with the principal’s permission. It prints on every temporary pass, including PDFs that advisers save.';
const STATUS = {
  loading: 'Loading the signature…',
  failed: 'Could not load the signature. Reload the page to try again.',
  none: 'No signature uploaded. Passes print with a space to sign by hand.',
  'name-changed': 'The principal’s name changed, so the old signature no longer prints. Upload the new principal’s signature.',
};

export async function readSignature(name, get = getPrincipalSignature) {
  if (!name) return { status: 'none', png: '' };
  try {
    const { status, contentBase64 } = await get(name);
    return { status, png: contentBase64 || '' };
  } catch { return { status: 'failed', png: '' }; }
}
export const signatureError = (error) => (/(?:invalid-argument|failed-precondition|permission-denied)$/.test(error?.code || '') && error.message)
  || 'The signature could not be saved. Please try again.';

// current: { status, png }; draft: a cleaned picture not saved yet; blocked: why nothing can be uploaded now.
export function SignaturePanel({ current, draft, name, title, blocked, busy, error, notice, onPick, onSave, onCancel, onRemove }) {
  const file = useRef(null);
  const png = draft || current.png;
  const message = draft ? '' : STATUS[current.status];
  const stored = current.status === 'ready' || current.status === 'name-changed';
  return (
    <Card style={{ padding: 24, maxWidth: 560, margin: '16px 0', fontFamily: T.body, color: T.ink }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16 }}>Principal’s signature</h2>
      <p style={{ margin: '0 0 12px', fontSize: 12, color: T.inkMuted }}>{NOTE}</p>
      {message && <p role={current.status === 'failed' ? 'alert' : 'status'} style={{ margin: '0 0 12px', fontSize: 13 }}>{message}</p>}
      {png && (
        // Always on white, as it prints, in the light and dark themes.
        <div style={{ background: '#ffffff', color: '#0a0a0a', border: '1px solid var(--t-border)', borderRadius: 8, padding: 16, marginBottom: 12, textAlign: 'center' }}>
          <img src={signatureDataUrl(png)} alt={`Signature of ${name}`} style={{ display: 'block', margin: '0 auto', maxWidth: 220, maxHeight: 120 }} />
          <div style={{ fontWeight: 700 }}>{name.toUpperCase()}</div>
          <div style={{ fontSize: 12 }}>{title.toUpperCase()}</div>
        </div>
      )}
      {blocked && <p style={{ margin: '0 0 12px', fontSize: 13 }}>{blocked}</p>}
      {error && <p role="alert" className="sims-feedback">{error}</p>}
      {notice && <p role="status" style={{ margin: '0 0 12px', fontSize: 13 }}>{notice}</p>}
      <input ref={file} type="file" accept="image/png,image/jpeg" hidden onChange={onPick} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {draft ? (
          <>
            <Btn variant="ghost" disabled={!!busy} onClick={onCancel}>Cancel</Btn>
            <Btn loading={busy === 'save'} disabled={!!busy || !!blocked} onClick={onSave}>Save signature</Btn>
          </>
        ) : (
          <>
            {stored && <Btn variant="ghost" disabled={!!busy} onClick={onRemove}>Remove</Btn>}
            <Btn loading={busy === 'pick'} disabled={!!busy || !!blocked || current.status === 'loading'} onClick={() => file.current?.click()}>{stored ? 'Replace' : 'Upload'}</Btn>
          </>
        )}
      </div>
    </Card>
  );
}

// name, title: as saved in Settings. nameChanged: the name field holds an unsaved change. saves: grows with each
// completed Settings save, because the new name shows here a moment before the server has it.
export default function PrincipalSignatureCard({ name, title, nameChanged, saves }) {
  const [current, setCurrent] = useState({ status: 'loading', png: '' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState(false);
  const run = useRef(0); // work started for another name, or before leaving the page, is dropped

  useEffect(() => {
    const mine = ++run.current;
    setCurrent({ status: 'loading', png: '' }); setDraft(''); setBusy(''); setError(''); setNotice('');
    readSignature(name).then((next) => { if (mine === run.current) setCurrent(next); });
    return () => { run.current += 1; };
  }, [name, saves]);

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same file can be chosen again
    if (!file) return;
    const mine = run.current;
    setBusy('pick'); setError(''); setNotice('');
    try {
      const png = await signatureFromFile(file);
      if (mine === run.current) setDraft(png);
    } catch (failure) { if (mine === run.current) setError(failure.message); }
    finally { if (mine === run.current) setBusy(''); }
  };
  const save = async () => {
    const mine = run.current;
    setBusy('save'); setError('');
    try {
      await savePrincipalSignature(draft, name);
      if (mine !== run.current) return;
      setCurrent({ status: 'ready', png: draft }); setDraft(''); setNotice('Signature saved.');
    } catch (failure) { if (mine === run.current) setError(signatureError(failure)); }
    finally { if (mine === run.current) setBusy(''); }
  };
  // Confirm reports a failure itself and stays open.
  const remove = async () => {
    await removePrincipalSignature();
    setConfirming(false); setCurrent({ status: 'none', png: '' }); setNotice('Signature removed.');
  };
  const blocked = nameChanged ? 'Save the principal’s new name first.' : name ? '' : 'Save the principal’s name first.';

  return (
    <>
      <SignaturePanel {...{ current, draft, name, title, blocked, busy, error, notice }} onPick={pick} onSave={save}
        onCancel={() => { setDraft(''); setError(''); }} onRemove={() => { setError(''); setNotice(''); setConfirming(true); }} />
      {confirming && (
        <Confirm title="Remove the signature?" label="Remove" message="New passes will print with a space to sign by hand. Passes already printed do not change."
          onYes={remove} onNo={() => setConfirming(false)} />
      )}
    </>
  );
}
```

- [ ] **Step 6: Add it to `src/pages/SettingsPage.jsx`.** Import the card; beside the other state add `const [saves, setSaves] = useState(0);`; after `await updateSettings(f);` add `setSaves((n) => n + 1);`; above the final `return` add `const savedName = String(settings?.principalName ?? '').trim();`; and between the main `</Card>` and `<InstallAppCard/>` add:

```jsx
      <PrincipalSignatureCard name={savedName} title={String(settings?.principalTitle ?? '').trim()} nameChanged={f.principalName.trim() !== savedName} saves={saves} />
```

- [ ] **Step 7: Run the Step 2 tests, then `npm test`.** Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): upload the principal's signature in Settings

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Print the signature and font from SIMS

**Files:**
- Modify: `src/pages/idCards/usePassPrinting.js` (`preparePasses`)
- Test: `src/pages/idCards/usePassPrinting.test.js`

**Interfaces:**
- Consumes: `loadPassFont()` (Task 2), `getPrincipalSignature(principalName)` (Task 3), `signatureDataUrl` (Task 1).
- Produces: each prepared item also has `signatureSrc` (a data URL or `''`), which `TempPassSheets` draws.

- [ ] **Step 1: Write the failing tests.** In `usePassPrinting.test.js` add `signature: null, font: null` to the hoisted `calls`, set `calls.signature = () => ({ status: 'none', contentBase64: null }); calls.font = () => {};` in `beforeEach`, and mock:

```js
vi.mock('../../data/principalSignature.js', () => ({ getPrincipalSignature: vi.fn(async (name) => calls.signature(name)) }));
vi.mock('../../../shared/passFont/index.js', () => ({ loadPassFont: vi.fn(async () => calls.font()) }));
```

Then add:

```js
describe('the signature and the font', () => {
  it('puts the signature on every card, asked for once under the name being printed', async () => {
    const asked = [];
    calls.signature = (name) => { asked.push(name); return { status: 'ready', contentBase64: 'SIG' }; };
    const { items } = await prepare([target('s1', 'r1', { photo: null }), target('s2', undefined, { photo: null })]);
    expect(asked).toEqual(['P']);
    expect(items.map((i) => i.signatureSrc)).toEqual(['data:image/png;base64,SIG', 'data:image/png;base64,SIG']);
    expect(loaded).toContain('data:image/png;base64,SIG');
  });
  it.each(['none', 'name-changed'])('prints a space to sign when the signature is %s', async (status) => {
    calls.signature = () => ({ status, contentBase64: null });
    const { items } = await prepare([target('s1', 'r1', { photo: null })]);
    expect(items.map((i) => i.signatureSrc)).toEqual(['']);
  });
  it.each([
    ['the signature cannot be fetched', () => { calls.signature = () => { throw new Error('down'); }; }],
    ['the signature cannot be shown', () => { calls.signature = () => ({ status: 'ready', contentBase64: 'BROKEN' }); }],
    ['the font cannot be loaded', () => { calls.font = () => { throw new Error('down'); }; }],
  ])('issues nothing when %s', async (_, arrange) => {
    arrange();
    await expect(prepare([target('s1', 'r1', { photo: null }), target('s2', undefined, { photo: null })])).rejects.toThrow();
    expect(calls.fulfil).toEqual([]);
    expect(calls.issue).toEqual([]);
  });
});
```

In the "fulfils requests and issues the rest" test change `expect(loaded[0]).toBe('logo.png')` to `expect(loaded).toContain('logo.png')`.

- [ ] **Step 2: Run** `npx vitest run src/pages/idCards/usePassPrinting.test.js`. Expected: FAIL.

- [ ] **Step 3: Implement.** Import `getPrincipalSignature` from `../../data/principalSignature.js`, `signatureDataUrl` from `../../../shared/principalSignature.js` and `loadPassFont` from `../../../shared/passFont/index.js`. In `preparePasses` replace `await load(TEMP_PASS_LOGO_URL);` with:

```js
  // What every card shares comes before anything is issued: if it fails, no pass exists and no lost code is replaced.
  const loadSignature = async () => {
    const src = signatureDataUrl((await getPrincipalSignature(principalName)).contentBase64);
    if (src) await load(src);
    return src;
  };
  const [signatureSrc] = await Promise.all([loadSignature(), load(TEMP_PASS_LOGO_URL), loadPassFont()]);
```

and end the returned card with `photoSrc, qrSrc, signatureSrc, principalName, principalTitle };`.

- [ ] **Step 4: Run the test, then `npm test`.** Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/idCards
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(sims): print the principal's signature on temporary passes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Print the signature and font from the Parent App

**Files:**
- Modify: `parent/src/lib/passPages.js` (`makePassPages`), `parent/src/strings.js:463`
- Test: `parent/src/lib/passPages.test.js`

**Interfaces:**
- Consumes: `getApprovedTempPassesFn` → `signature: base64 | null` (Task 1; missing on an older backend), `loadPassFont()` and `drawCard` (Task 2).
- Produces: each card passed to `render` has `pass.hasSignature` and `images.signature`.

- [ ] **Step 1: Write the failing tests.** In `passPages.test.js` add `font: vi.fn(async () => {}),` to `setup`'s `deps`, and inside `describe('makePassPages')`:

```js
  it('draws the signature that came with the passes on every card, loaded once', async () => {
    const { deps, pages } = setup({ signature: 'SIG' });
    await make(2, deps);
    expect(pages[0]).toHaveLength(2);
    for (const card of pages[0]) {
      expect(card.pass.hasSignature).toBe(true);
      expect(card.images.signature).toEqual({ src: 'data:image/png;base64,SIG' });
    }
    expect(deps.load.mock.calls.filter(([src]) => src === 'data:image/png;base64,SIG')).toHaveLength(1);
  });
  it.each([['no signature', null], ['an older backend', undefined]])('leaves the space to sign with %s', async (_, signature) => {
    const { deps, pages } = setup({ signature });
    await make(1, deps);
    expect(pages[0][0].pass.hasSignature).toBe(false);
    expect(pages[0][0].images.signature).toBeNull();
  });
  it('makes nothing when the signature cannot be shown', async () => {
    const { deps, pages } = setup({ signature: 'SIG' }, { load: async (src) => { if (src.endsWith('SIG')) throw new Error('bad'); return { src }; } });
    await expect(make(1, deps)).rejects.toThrow('bad');
    expect(pages).toEqual([]);
  });
  it('does not open the passes until the font is ready', async () => {
    const { deps } = setup({}, { font: async () => { throw new Error('font'); } });
    await expect(make(1, deps)).rejects.toThrow('font');
    expect(deps.open).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run** `(cd parent && npx vitest run src/lib/passPages.test.js)`. Expected: FAIL.

- [ ] **Step 3: Implement.** Import `signatureDataUrl` from `'../../../shared/principalSignature.js'` and `loadPassFont` from `'../../../shared/passFont/index.js'`. In `makePassPages` add `font = loadPassFont` to the destructured `deps`. Before `const answer = await open(...)` add:

```js
  // Opening passes is recorded, so what can fail without them comes first.
  const [logo] = await Promise.all([load(logoUrl), font()]);
  if (!isCurrent()) return undefined;
```

Remove the later `const logo = await load(logoUrl);`, and after `const { principalName, principalTitle } = answer;` add:

```js
  const signature = answer.signature ? await load(signatureDataUrl(answer.signature)) : null;
```

Return each card as:

```js
    return { pass: { ...pass, principalName, principalTitle, hasSignature: !!signature }, images: { logo, photo: picture, qr: await qr(pass.code), signature } };
```

In `parent/src/strings.js` change `8.5 cm` to `7.9 cm` in `passPagesSize`.

- [ ] **Step 4: Run the test, then `npm --prefix parent test`.** Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add parent/src
git -c gc.auto=0 -c maintenance.auto=false commit -m "feat(parent): print the principal's signature on approved passes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Full check, sample sheet and release checklist

**Files:**
- Create: `docs/releases/2026-12-10-temp-pass-new-layout/README.md`
- Modify only if the visual check finds a fault: `shared/tempPassCard.js` and its tests

**Interfaces:**
- Consumes: everything above.
- Produces: `.superpowers/sample/temporary-pass-sample.pdf` (git-ignored) for the user to approve, and the release checklist.

- [ ] **Step 1: Run every suite.** `npm test`; `npm --prefix parent test`; `npm --prefix functions test`; the emulator tests for `test/emulator`; the rules tests with no file named. Expected: PASS, apart from tests already marked as skipped. Known slow test: `sectionEditing.test.js` "two coordinators move sections concurrently"; if it is the only failure, run that file again with `--testTimeout=60000`.

- [ ] **Step 2: Build both apps with placeholder settings** into `.superpowers/sample/` (confirm with `git check-ignore .superpowers/sample`). Expected: the three font files are emitted as assets, the Parent initial load is under 260 KB, and neither the font nor the card is part of it.

- [ ] **Step 3: Compare the two apps and the artwork in a browser.** Make a git-ignored page under `.superpowers/sample/`, served by a Vite dev server, that renders with made-up data: `TempPassSheets` (SVG), `drawPage` (canvas) and the covered reference, side by side. Cards: a short name; `DELA CRUZ-VILLANUEVA, MARIA CRISTINA S.` with `GRADE 12 – SAINT LORENZO RUIZ · TVL-ICT`; no photo; no signature; `MUÑOZ, NIÑO Ñ.`. Draw the sample photo as a plain silhouette and the signature as a made-up squiggle. Check and write down:
  - SVG and canvas differ by no more than 1 px at card size, apart from anti-aliasing;
  - header, side text, photo, QR box, names and footer sit where the reference has them, and the name is Poppins, not Arial;
  - nothing overlaps or leaves the card; long names stay readable;
  - every QR code on the sheet decodes from the page picture, also at half size (`BarcodeDetector`, or a decoder already in `node_modules`; add no dependency);
  - the SIMS print layout gives one A4 page for four passes and two for five.

- [ ] **Step 4: Check Settings in a browser** against the emulators: upload a photo-like picture of a made-up signature, a transparent PNG, a blank picture and a dark one; save; replace; remove; change the principal's name; light and dark themes; 375 px wide. Then prepare passes in SIMS with and without a signature.

- [ ] **Step 5: Make the sample** with `makePassPages` and injected made-up data: one A4 page with four cards (with photo, without photo, long name, without signature). Save it as `.superpowers/sample/temporary-pass-sample.pdf`, and stop every server you started by its own process id. The coordinator sends the sample to the user; the release waits for the user's approval.

- [ ] **Step 6: Write `docs/releases/2026-12-10-temp-pass-new-layout/README.md`**

```markdown
# Release: new temporary ID pass layout and principal's signature

Spec: `docs/superpowers/specs/2026-12-10-temp-pass-new-layout-design.md`. Status: not published.

Production differs from `master`. Start from the newest record under `docs/audits/deployments/` (when this was
written, `2026-12-10-adviser-pass-printing`), and follow the detailed steps and traps in
`docs/releases/2026-12-10-adviser-pass-printing/README.md`. The user runs every publish step.

| Part | Expected before this release |
|---|---|
| SIMS hosting | `d357c3fd6c200c45`, 71 files; tree in the `adviser-pass-printing` kit, `sims/tree/sims` |
| Parent hosting | `1f2b6fa6ecfd5b29`, 70 files |
| Functions | 99; `getapprovedtemppassesfn-00001-dux` |
| Firestore rules | `f001ddda` |

Stop if production shows anything else, and find the newer release first.

## Before

- [ ] The user approved the sample sheet, and the principal agreed to the signature being used.
- [ ] The branch is merged; release from `master`, not from the branch.
- [ ] The live rules still have no rule matching `settings/principal_signature` (only `settings/app` and
      `settings/parent_portal`, and no `{document=**}`). Stop if they do: the signature would be readable.

## 1. Functions, by name only

- [ ] Prepare the backend tree as in the earlier checklist. It must contain `shared/principalSignature.js`,
      `shared/tempPassCard.js` and `functions/src/handlers/principalSignature.js`. `shared/passFont` is not needed.
- [ ] Run its unit and emulator suites. Compare the live source of `getApprovedTempPassesFn` with the tree; stop
      if more than this feature differs.
- [ ] Deploy `savePrincipalSignatureFn`, `removePrincipalSignatureFn`, `getPrincipalSignatureFn` (new) and
      `getApprovedTempPassesFn` (changed). Answer **N** to any question about deleting functions.
- [ ] All four are `ACTIVE`, and there are 102 functions.

## 2. SIMS

- [ ] Copy the live tree; build it unchanged and confirm it matches production. Then port only this feature's
      `src/` and `shared/` files, with `shared/passFont/` whole. Hand-port a file whose live copy differs.
- [ ] Run `npm test`, build, and check: the reCAPTCHA site key is in exactly one script, no local addresses, the
      three `.woff2` files are present, and only the ID Cards, Settings and shared pass chunks changed.
- [ ] Publish with the kit's config and `.firebaserc`, then byte-check every file.

## 3. Parent App

- [ ] `npm run deploy:parent` from merged `master`, with `PARENT_ENV_DIR` in a worktree. Initial load under
      260 KB. Byte-check every file.

## 4. Signature

- [ ] An administrator opens SIMS Settings, checks the principal's name and title, uploads the signature, checks
      the preview and saves. Until then passes print with a space to sign by hand.

## After

- [ ] Prepare one pass in SIMS and one approved pass in the Parent App: same card, with the signature.
- [ ] Print at 100%: 79.3 × 134.8 mm. Scan both at the gate, and one pass printed in the old layout.
- [ ] A learner without a photo shows "Attach photo", "1.5 × 1.5 in".
- [ ] Save the PDF on a phone and on a computer.
- [ ] Record the release under `docs/audits/deployments/`. Never include the signature or a real pass.

## Rollback

Parent, then SIMS, through Hosting release history; then `getApprovedTempPassesFn` to its earlier Cloud Run
revision. The new functions can stay unused. QR codes do not change, so passes in either layout keep working.
To stop printing the signature only, press **Remove** in Settings.
```

- [ ] **Step 7: Commit**

```bash
git add docs/releases/2026-12-10-temp-pass-new-layout shared
git -c gc.auto=0 -c maintenance.auto=false commit -m "docs: release checklist for the new temporary pass layout

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
