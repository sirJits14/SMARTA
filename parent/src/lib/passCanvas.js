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
  ctx.fontKerning = 'normal'; // SVG kerns text fully, so unpinned names must not come out wider here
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
