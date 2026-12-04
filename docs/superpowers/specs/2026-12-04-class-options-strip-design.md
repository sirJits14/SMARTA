# Class options strip — design

Date: 2026-12-04. Surface: Parent App, School mode, Class tab (adviser). Mode: Operate.

## Problem

Under the class summary card, the adviser's options are five ghost buttons with long labels
(Add learner, Learner photos, Request temporary pass, Request QR reprint, Download SF2), centered and
wrapping. On a phone they break into about three uneven rows, with a loose "N requests waiting for
approval" link and sometimes an SF2 note line under them. The adviser uses all five often, so they
must stay one tap away; the result just has to look calm and ordered.

## Decisions (confirmed with the user)

- **Icon strip.** One row of equal-width tiles: an icon in a soft rounded square over a short label.
- **Short labels.** `Add learner`, `Photos`, `Temp pass`, `QR reprint`, `SF2`. The full names stay as each
  tile's accessible name (`Add learner`, `Learner photos`, `Request temporary pass`, `Request QR reprint`,
  `Download SF2`) and as the titles of the sheets they open (unchanged). Where a full name does not contain
  its short label (only `Temp pass`), the accessible name leads with the label (`Temp pass: Request temporary
  pass`), so voice-control users can say what they see (WCAG 2.5.3).
- **Requests tile.** A sixth tile, `Requests`, appears only while the adviser has any learner
  add/remove requests (`requestTotal > 0`). It opens the existing requests sheet. While requests are
  waiting, it carries a count badge; once all are decided it shows no badge (it still opens past requests).
  The separate text link goes away.
- **SF2 unavailable.** When SF2 can't be made (the class has no learners), the SF2 tile stays in place,
  dimmed. Tapping it shows the reason (`S.sf2NoLearners`) in one status line under the strip. The old
  note line beside the buttons goes away.

## Layout and look

- The strip sits where `.class-actions` sits now: under the summary card, above the roster.
- A grid with one column per visible tile, all columns equal (`repeat(n, minmax(0, 1fr))`), so 2 to 6
  tiles always fill the row evenly and nothing wraps. The labels may wrap to two lines, centered.
- Tile: a 44×44 rounded square (radius 14 px) in `--t-tint` with a `--t-primary-deep` icon (size 22),
  over a 12 px label in `--t-muted`. The whole tile is the button; the hit area is at least 44 px tall
  and the full column width.
- Hover/press: the square darkens slightly; press feedback uses the existing short ease-out
  transitions and respects `prefers-reduced-motion`. Focus: the Class tab's existing
  `2px solid var(--t-focus)` outline on the tile.
- Unavailable tile: the square uses `--t-disabled-bg` and the icon and label use
  `--t-disabled-ink`. It stays focusable and tappable (`aria-disabled="true"`, not `disabled`), so a tap can
  explain itself.
- Badge: a small pill on the icon square's top right corner, `--t-absent` fill with `--t-on-primary` text (white in
  light, near-black in dark, where `--t-absent` is a light red and white text would fail contrast), 11–12 px
  number, ringed with the page color so it reads against the square (as the nav's unread dot does).
  Counts above 9 show `9+`.
- Icons: `plusSquare` (Add learner), `camera` (Photos), `idCard` (Temp pass), a new `qr` icon (QR reprint),
  `download` (SF2), `inbox` (Requests). The new `qr` icon follows the existing inline-path style in
  `Icon.jsx`; Temp pass and QR reprint no longer share an icon.
- Works in light and dark through the existing `--t-*` tokens; no new colors.

## Behavior and states

- A tile appears only when its handler is given, exactly as today's buttons (Add learner and SF2 are
  hidden after the school year ends; Photos, Temp pass and QR reprint follow the adviser's rights).
- No tiles and no requests: the strip renders nothing (as today).
- SF2 reason: tapping the dimmed SF2 tile sets a status line (`role="status"`) under the strip with the
  hint. It stays while the tile is unavailable and disappears once SF2 becomes available.
- Requests tile accessible name: `Requests, N waiting for approval` (singular `1 waiting for approval`)
  when some are waiting, else `Past requests`.
- The group keeps `role="group"` with `aria-label={S.classActions}`.

## Out of scope

The sheets these tiles open, the summary card, Select / Past days, the roster, Learner history, SIMS, and
any backend. No functions, rules, or indexes change; this is a Parent-only release (`hosting:parent`).

## Files

- `parent/src/screens/school/ClassActions.jsx` — the strip.
- `parent/src/screens/school/ClassTab.css` — strip styles (replace `.class-actions` rules).
- `parent/src/components/Icon.jsx` — add `qr`.
- `parent/src/strings.js` — the short labels and the Requests names.
- `parent/src/screens/school/ClassActions.test.js` — updated tests: visible tiles and order, short labels with
  full accessible names, Requests tile only with requests and its badge text (1, 2, `9+`), SF2 dimmed with
  `aria-disabled` and its reason, nothing rendered with no actions.

## Testing

Unit tests as above (Vitest, static render). A browser check of the Class tab at 375 px and 320 px wide,
light and dark, with 2, 5 and 6 tiles, the SF2 reason, and keyboard focus.
