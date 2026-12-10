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
