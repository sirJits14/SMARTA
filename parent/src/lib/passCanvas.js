// Temporary passes drawn on a canvas from the shared card definition (spec 2026-12-10), so an adviser's
// printout matches the office's. A page is A4 at 300 dpi with up to four cards.
import { CARD, CARD_MM, FONT_STACKS, PAGE_MM, SLOTS_MM, passCardShapes } from '../../../shared/tempPassCard.js';

const PX_PER_MM = 300 / 25.4;
export const PAGE_PX = { width: Math.round(PAGE_MM.width * PX_PER_MM), height: Math.round(PAGE_MM.height * PX_PER_MM) };
const CARD_SCALE = (CARD_MM.width * PX_PER_MM) / CARD.width;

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
