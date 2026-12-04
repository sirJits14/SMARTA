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
