# Class Options Strip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the adviser's five wrapping ghost buttons on the Parent App Class tab with one calm row of equal icon tiles, plus a Requests tile with a count badge and a dimmed SF2 tile that explains itself.

**Architecture:** `ClassActions.jsx` keeps its props (so `ClassTab.jsx` does not change) and renders a CSS grid of tile buttons. Pure helpers (`badgeText`, `tileName`, `requestsName`) carry the testable logic; the static-render Vitest tests cover markup, and a temporary browser harness covers the look and the SF2 tap. Styles live in `ClassTab.css` and use only existing `--t-*` theme tokens.

**Tech Stack:** React 19, Vite, Vitest (node environment, `renderToStaticMarkup`; no DOM library), plain CSS with the shared theme tokens from `shared/theme/theme.css`.

Spec: `docs/superpowers/specs/2026-12-04-class-options-strip-design.md`.

## Global Constraints

- Visible short labels, exactly: `Add learner`, `Photos`, `Temp pass`, `QR reprint`, `SF2`, `Requests`.
- Full names stay the accessible names: `Add learner`, `Learner photos`, `Request temporary pass`, `Request QR reprint`, `Download SF2` (the existing strings `S.addLearnerButton`, `S.photosButton`, `S.passRequestButton`, `S.qrRequestButton`, `S.sf2Button`). Where the full name does not contain the visible label (only `Temp pass`), the accessible name is `<label>: <full name>` so voice-control users can say what they see (WCAG 2.5.3).
- Tile order: Add learner, Photos, Temp pass, QR reprint, SF2, Requests. A tile appears only when its handler is given; Requests appears only when `requestTotal > 0`.
- Requests badge: shown only while `requestWaiting > 0`; text is the count, `9+` above 9; accessible name `Requests, N waiting for approval` (same wording for 1), else `Past requests`.
- SF2 with a hint: tile stays in place, dimmed, `aria-disabled="true"` (never the `disabled` attribute), tapping shows the hint in a `role="status"` line under the strip; the line clears when the hint goes away. Tapping a dimmed SF2 tile never calls `onSf2`.
- Icons: `plusSquare`, `camera`, `idCard`, new `qr`, `download`, `inbox`.
- Colors only from existing tokens: tile square `--t-tint` / icon `--t-primary-deep`; label `--t-muted`; dimmed `--t-disabled-bg` / `--t-disabled-ink`; badge `--t-absent` fill with `--t-on-primary` text, ringed with `--t-bg`; focus `2px solid var(--t-focus)`, offset 2px. Respect `prefers-reduced-motion`.
- Icon square 44×44, radius 14 px; label 12 px; tap target at least 44 px tall and the full column width.
- No changes to the sheets, summary card, Select / Past days, roster, Learner history, SIMS, functions, rules or indexes.
- Never run `npm install` / `npm ci` in the worktree; never kill node by name (stop only your own process).
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

- `parent/src/strings.js` — add the tile labels and the Requests wording (modify, near `classActions`, line 321).
- `parent/src/lib/strings.test.js` — assert the new strings.
- `parent/src/components/Icon.jsx` — add the `qr` icon (one line after `idCard`, line 44).
- `parent/src/screens/school/ClassActions.jsx` — the strip (rewrite).
- `parent/src/screens/school/ClassActions.test.js` — tests (rewrite).
- `parent/src/screens/school/ClassTab.css` — strip styles (replace lines 16–17).

Run tests from `parent/`: `npx vitest run <files>` (the worktree's `node_modules` are junctions; they already exist).

---

### Task 1: Tile strip markup, strings and QR icon

**Files:**
- Modify: `parent/src/strings.js:321`
- Modify: `parent/src/lib/strings.test.js` (add one `it` inside the existing `describe`)
- Modify: `parent/src/components/Icon.jsx:44`
- Rewrite: `parent/src/screens/school/ClassActions.jsx`
- Rewrite: `parent/src/screens/school/ClassActions.test.js`

**Interfaces:**
- Consumes: `ClassActions` props, unchanged: `{ onAddLearner, onPhotos, onPassRequest, onQrReprint, onSf2, sf2Hint = '', requestTotal = 0, requestWaiting = 0, onOpenRequests }`.
- Produces (named exports of `ClassActions.jsx`): `badgeText(n: number): string`, `tileName(label: string, full: string): string`, `requestsName(waiting: number): string`; class names used by Task 2: `class-actions`, `class-tiles` (with inline style `--tiles: <count>`), `class-tile`, `class-tile--off`, `class-tile-icon`, `class-tile-badge`, `class-tile-label`, `class-actions-reason`.

- [ ] **Step 1: Write the failing string test**

In `parent/src/lib/strings.test.js`, add this `it` right after the `'has the SF2 download strings'` test:

```js
  it('has the class tile labels', () => {
    expect(S).toMatchObject({
      tileAddLearner: 'Add learner', tilePhotos: 'Photos', tilePass: 'Temp pass', tileQr: 'QR reprint', tileSf2: 'SF2',
      tileRequests: 'Requests', requestsTileWaiting: 'waiting for approval',
    });
  });
```

- [ ] **Step 2: Replace the ClassActions tests**

Replace the whole of `parent/src/screens/school/ClassActions.test.js` with:

```js
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import ClassActions, { badgeText, requestsName, tileName } from './ClassActions.jsx';

const render = (props) => renderToStaticMarkup(createElement(ClassActions, props));
const all = { onAddLearner() {}, onPhotos() {}, onPassRequest() {}, onQrReprint() {}, onSf2() {} };

describe('ClassActions helpers', () => {
  it('caps the badge at 9+', () => {
    expect(badgeText(1)).toBe('1');
    expect(badgeText(9)).toBe('9');
    expect(badgeText(10)).toBe('9+');
  });
  it('keeps the full name when it already contains the visible label, else leads with the label', () => {
    expect(tileName('QR reprint', 'Request QR reprint')).toBe('Request QR reprint');
    expect(tileName('Photos', 'Learner photos')).toBe('Learner photos');
    expect(tileName('Temp pass', 'Request temporary pass')).toBe('Temp pass: Request temporary pass');
  });
  it('names the Requests tile by what is waiting', () => {
    expect(requestsName(1)).toBe('Requests, 1 waiting for approval');
    expect(requestsName(12)).toBe('Requests, 12 waiting for approval');
    expect(requestsName(0)).toBe(S.requestsPast);
  });
});

describe('ClassActions', () => {
  it('shows nothing when no action is available', () => {
    expect(render({})).toBe('');
  });
  it('shows every tile in order with short labels and full accessible names', () => {
    const html = render(all);
    expect(html).toContain(`aria-label="${S.classActions}"`);
    const labels = [S.tileAddLearner, S.tilePhotos, S.tilePass, S.tileQr, S.tileSf2].map((l) => html.indexOf(`>${l}<`));
    expect(labels.every((i) => i > -1)).toBe(true);
    expect([...labels].sort((a, b) => a - b)).toEqual(labels);
    for (const name of [S.addLearnerButton, S.photosButton, `${S.tilePass}: ${S.passRequestButton}`, S.qrRequestButton, S.sf2Button])
      expect(html).toContain(`aria-label="${name}"`);
    expect(html).toContain('--tiles:5');
    expect(html).not.toContain('p-btn');
  });
  it('shows a tile only when its handler is given', () => {
    const html = render({ onPhotos() {} });
    expect(html).toContain(`>${S.tilePhotos}<`);
    expect(html).not.toContain(`>${S.tileAddLearner}<`);
    expect(html).not.toContain(`>${S.tileQr}<`);
    expect(html).toContain('--tiles:1');
    expect(render({ onPassRequest() {} })).not.toContain(S.qrRequestButton);
  });
  it('gives Temp pass and QR reprint different icons', () => {
    const pass = render({ onPassRequest() {} });
    const qr = render({ onQrReprint() {} });
    expect(pass.slice(pass.indexOf('<svg'))).not.toEqual(qr.slice(qr.indexOf('<svg')));
  });
  it('dims SF2 without disabling it while there is a hint, and keeps the reason hidden until tapped', () => {
    const html = render({ onSf2() {}, sf2Hint: S.sf2NoLearners });
    expect(html).toContain('class-tile class-tile--off');
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('role="status"');
    expect(html).not.toContain(S.sf2NoLearners);
  });
  it('leaves SF2 plain and adds no status line without a hint', () => {
    const html = render({ onSf2() {} });
    expect(html).not.toContain('class-tile--off');
    expect(html).not.toContain('aria-disabled');
    expect(html).not.toContain('role="status"');
  });
  it('adds a Requests tile with a badge while requests are waiting', () => {
    const html = render({ ...all, requestTotal: 3, requestWaiting: 2, onOpenRequests() {} });
    expect(html).toContain(`aria-label="${S.tileRequests}, 2 ${S.requestsTileWaiting}"`);
    expect(html).toContain('class-tile-badge');
    expect(html).toContain('>2<');
    expect(html).toContain('--tiles:6');
    expect(html.indexOf(`>${S.tileSf2}<`)).toBeLessThan(html.indexOf(`>${S.tileRequests}<`));
  });
  it('caps the badge at 9+', () => {
    expect(render({ requestTotal: 12, requestWaiting: 12, onOpenRequests() {} })).toContain('>9+<');
  });
  it('keeps the Requests tile without a badge once all are decided, and hides it with no requests', () => {
    const past = render({ requestTotal: 2, requestWaiting: 0, onOpenRequests() {} });
    expect(past).toContain(`aria-label="${S.requestsPast}"`);
    expect(past).not.toContain('class-tile-badge');
    expect(render({ onAddLearner() {}, requestTotal: 0 })).not.toContain(`>${S.tileRequests}<`);
  });
});
```

- [ ] **Step 3: Run the tests to see them fail**

Run (from `parent/`): `npx vitest run src/screens/school/ClassActions.test.js src/lib/strings.test.js`
Expected: FAIL — `badgeText` / `tileName` / `requestsName` are not exported, and the tile strings are undefined.

- [ ] **Step 4: Add the strings**

In `parent/src/strings.js`, replace line 321:

```js
  classActions: 'Class actions',
```

with:

```js
  classActions: 'Class actions',
  // Class tab tiles: short visible labels. The full names (addLearnerButton, photosButton, …) stay the accessible names.
  tileAddLearner: 'Add learner',
  tilePhotos: 'Photos',
  tilePass: 'Temp pass',
  tileQr: 'QR reprint',
  tileSf2: 'SF2',
  tileRequests: 'Requests',
  requestsTileWaiting: 'waiting for approval',
```

- [ ] **Step 5: Add the QR icon**

In `parent/src/components/Icon.jsx`, insert after the `idCard` line (line 44):

```jsx
      {name === 'qr' && <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M14 14h3v3h-3zM20.5 14v.01M20.5 20.5v.01M17 20.5h.01M14 20.5v.01M20.5 17.25v.01" /></>}
```

- [ ] **Step 6: Rewrite ClassActions**

Replace the whole of `parent/src/screens/school/ClassActions.jsx` with:

```jsx
import { useEffect, useState } from 'react';
import S from '../../strings.js';
import Icon from '../../components/Icon.jsx';

// The count on the Requests tile; anything above 9 reads "9+" so the badge stays small.
export const badgeText = (n) => (n > 9 ? '9+' : String(n));

// A tile's accessible name: its full name, which must contain the short label people see, so voice
// control ("tap QR reprint") still works. When it doesn't ("Temp pass"), lead with the label.
export const tileName = (label, full) => (full.toLowerCase().includes(label.toLowerCase()) ? full : `${label}: ${full}`);

// The Requests tile's accessible name: how many learner requests wait for approval, or past requests.
export const requestsName = (waiting) => (waiting > 0 ? `${S.tileRequests}, ${waiting} ${S.requestsTileWaiting}` : S.requestsPast);

function Tile({ icon, label, name, onClick, off = false, badge = '' }) {
  return (
    <button type="button" className={off ? 'class-tile class-tile--off' : 'class-tile'} aria-label={name}
      aria-disabled={off ? 'true' : undefined} onClick={onClick}>
      <span className="class-tile-icon">
        <Icon name={icon} size={22} />
        {badge && <span className="class-tile-badge" aria-hidden="true">{badge}</span>}
      </span>
      <span className="class-tile-label">{label}</span>
    </button>
  );
}

// The Class tab's options, under the summary card: one row of equal icon tiles. A tile appears only when
// its handler is given. With `sf2Hint`, the SF2 tile stays in place, dimmed, and a tap shows the hint
// under the strip. The Requests tile appears while there are learner requests; its badge counts the
// ones waiting for approval.
export default function ClassActions({ onAddLearner, onPhotos, onPassRequest, onQrReprint, onSf2, sf2Hint = '', requestTotal = 0, requestWaiting = 0, onOpenRequests }) {
  const [showReason, setShowReason] = useState(false);
  useEffect(() => { if (!sf2Hint) setShowReason(false); }, [sf2Hint]);

  const tiles = [
    onAddLearner && { key: 'add', icon: 'plusSquare', label: S.tileAddLearner, full: S.addLearnerButton, onClick: onAddLearner },
    onPhotos && { key: 'photos', icon: 'camera', label: S.tilePhotos, full: S.photosButton, onClick: onPhotos },
    onPassRequest && { key: 'pass', icon: 'idCard', label: S.tilePass, full: S.passRequestButton, onClick: onPassRequest },
    onQrReprint && { key: 'qr', icon: 'qr', label: S.tileQr, full: S.qrRequestButton, onClick: onQrReprint },
    onSf2 && { key: 'sf2', icon: 'download', label: S.tileSf2, full: S.sf2Button, off: Boolean(sf2Hint), onClick: sf2Hint ? () => setShowReason(true) : onSf2 },
  ].filter(Boolean);
  const requestsTile = requestTotal > 0 && (
    <Tile key="requests" icon="inbox" label={S.tileRequests} name={requestsName(requestWaiting)} onClick={onOpenRequests}
      badge={requestWaiting > 0 ? badgeText(requestWaiting) : ''} />
  );
  const count = tiles.length + (requestsTile ? 1 : 0);
  if (count === 0) return null;

  return (
    <div className="class-actions">
      <div className="class-tiles" role="group" aria-label={S.classActions} style={{ '--tiles': count }}>
        {tiles.map((t) => <Tile key={t.key} icon={t.icon} label={t.label} name={tileName(t.label, t.full)} off={t.off} onClick={t.onClick} />)}
        {requestsTile}
      </div>
      {onSf2 && sf2Hint && <p className="class-actions-reason" role="status">{showReason ? sf2Hint : ''}</p>}
    </div>
  );
}
```

- [ ] **Step 7: Run the tests to see them pass**

Run (from `parent/`): `npx vitest run src/screens/school/ClassActions.test.js src/lib/strings.test.js src/screens/school/ClassTab.test.js`
Expected: PASS, all three files. (`ClassTab.test.js` still finds `S.sf2Button` and `S.addLearnerButton` inside the tiles' `aria-label`s and `aria-label="Class actions"` on the group.)

If `--tiles:5` is not found, print the render (`console.log(render(all))`) and check how React serialises the custom property in the style attribute; adjust only the test's expected substring to React's actual output (for example `--tiles:5` vs `--tiles: 5`), not the component.

- [ ] **Step 8: Run the whole Parent suite**

Run (from `parent/`): `npx vitest run`
Expected: PASS (no other file references the removed `p-btn--ghost` buttons or the old requests link).

- [ ] **Step 9: Commit**

```bash
git add parent/src/strings.js parent/src/lib/strings.test.js parent/src/components/Icon.jsx parent/src/screens/school/ClassActions.jsx parent/src/screens/school/ClassActions.test.js
git commit -m "Class tab options as one row of icon tiles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Strip styles and browser check

**Files:**
- Modify: `parent/src/screens/school/ClassTab.css:16-17`
- Temporary (never committed): `parent/tiles-harness.html`, `parent/src/tilesHarness.jsx`

**Interfaces:**
- Consumes: the class names and the `--tiles` custom property from Task 1.
- Produces: final styles; nothing else depends on them.

- [ ] **Step 1: Replace the old action-row rules**

In `parent/src/screens/school/ClassTab.css`, replace these two lines (16–17):

```css
.class-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 12px; margin: -6px 0 16px; }
.class-actions .class-note { margin: 0; text-align: center; }
```

with:

```css
/* Class options: one row of equal icon tiles (ClassActions). Columns shrink together on narrow phones and
   stop at 88 px on wide screens, so 1 to 6 tiles always sit evenly in one centered row. */
.class-actions { margin: -6px 0 16px; }
.class-tiles { display: grid; grid-template-columns: repeat(var(--tiles, 5), minmax(0, 88px)); justify-content: center; gap: 4px; }
.class-tile { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; min-height: 44px; padding: 4px 2px; border: 0; border-radius: 14px; background: none; color: var(--t-muted); font: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.class-tile-icon { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 14px; background: var(--t-tint); color: var(--t-primary-deep); transition: background-color 0.15s ease-out, transform 0.15s ease-out; }
.class-tile-label { max-width: 100%; font-size: 12px; font-weight: 500; line-height: 1.25; text-align: center; }
@media (hover: hover) { .class-tile:hover .class-tile-icon { background: color-mix(in srgb, var(--t-primary) 16%, var(--t-tint)); } }
.class-tile:active .class-tile-icon { transform: scale(0.94); }
.class-tile:focus-visible { outline: 2px solid var(--t-focus); outline-offset: 2px; }
.class-tile--off { cursor: default; }
.class-tile--off .class-tile-icon, .class-tile--off:hover .class-tile-icon { background: var(--t-disabled-bg); color: var(--t-disabled-ink); }
.class-tile--off .class-tile-label { color: var(--t-disabled-ink); }
.class-tile--off:active .class-tile-icon { transform: none; }
.class-tile-badge { position: absolute; top: -6px; right: -8px; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--t-absent); color: var(--t-on-primary); box-shadow: 0 0 0 2px var(--t-bg); font-size: 11px; font-weight: 700; line-height: 20px; text-align: center; font-variant-numeric: tabular-nums; }
.class-actions-reason { margin: 8px 0 0; color: var(--t-muted); font-size: 13px; line-height: 1.5; text-align: center; }
.class-actions-reason:empty { margin: 0; }
@media (prefers-reduced-motion: reduce) { .class-tile-icon { transition: none; } .class-tile:active .class-tile-icon { transform: none; } }
```

- [ ] **Step 2: Make a temporary harness**

Create `parent/src/tilesHarness.jsx`:

```jsx
import { createRoot } from 'react-dom/client';
import './app.css';
import './screens/school/ClassTab.css';
import ClassActions from './screens/school/ClassActions.jsx';
import S from './strings.js';

const noop = () => {};
const all = { onAddLearner: noop, onPhotos: noop, onPassRequest: noop, onQrReprint: noop, onSf2: noop };
const cases = [
  ['Five tiles', all],
  ['Six tiles, 2 waiting', { ...all, requestTotal: 3, requestWaiting: 2, onOpenRequests: noop }],
  ['Six tiles, 12 waiting', { ...all, requestTotal: 12, requestWaiting: 12, onOpenRequests: noop }],
  ['SF2 unavailable (tap it)', { ...all, sf2Hint: S.sf2NoLearners }],
  ['Year ended: two tiles', { onPhotos: noop, onPassRequest: noop }],
];
createRoot(document.getElementById('root')).render(
  <main style={{ padding: 16, maxWidth: 520, margin: '0 auto' }}>
    {cases.map(([title, props]) => <section key={title}><h3 style={{ font: '600 13px system-ui', margin: '20px 0 12px' }}>{title}</h3><ClassActions {...props} /></section>)}
  </main>,
);
```

Create `parent/tiles-harness.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Tiles harness</title>
<link rel="stylesheet" href="../shared/theme/theme.css" /></head>
<body style="background: var(--t-bg); color: var(--t-ink); margin: 0;"><div id="root"></div><script type="module" src="/src/tilesHarness.jsx"></script></body>
</html>
```

If `app.css` or the theme sheet does not load in the harness, find how `parent/src/main.jsx` (or `index.html`) loads the theme and import it the same way in `tilesHarness.jsx` instead of the `<link>`.

- [ ] **Step 3: Look at it**

Start Vite from `parent/` on a free port in the background (`npx vite --port 5190 --strictPort`), open `http://localhost:5190/tiles-harness.html`, and check at 375 px and 320 px wide, in light and in dark (`prefers-color-scheme`):
- every case is a single row; columns are equal; labels wrap to at most two lines and nothing overflows;
- `Temp pass` and `QR reprint` icons differ; the QR icon reads as a QR code at 22 px;
- the badge sits on the icon square's top right corner, readable in both themes; `12` shows `9+`;
- the dimmed SF2 tile shows the reason line only after a tap; Tab reaches every tile and shows the focus ring;
- at 520 px wide, tiles stop at 88 px and the row is centered.

Fix any problem in `ClassTab.css` (or the icon path) and look again. Stop only the Vite process you started (by its own PID / task), never node by name.

- [ ] **Step 4: Remove the harness**

Delete `parent/src/tilesHarness.jsx` and `parent/tiles-harness.html`. Run `git status --short` and confirm only `parent/src/screens/school/ClassTab.css` (and, if changed, `Icon.jsx`) is modified.

- [ ] **Step 5: Run the Parent suite**

Run (from `parent/`): `npx vitest run`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add parent/src/screens/school/ClassTab.css
git commit -m "Style the Class tab option tiles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
