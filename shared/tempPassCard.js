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
