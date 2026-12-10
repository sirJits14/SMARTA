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
