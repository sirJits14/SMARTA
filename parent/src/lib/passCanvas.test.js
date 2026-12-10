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
  it('kerns text as SVG does', () => {
    const { ctx, calls, of } = fakeContext();
    drawCard(ctx, pass, images);
    const kerning = calls.filter(([key, name]) => key === 'set' && name === 'fontKerning');
    expect(of('fillText').length).toBeGreaterThan(0);
    expect(kerning.length).toBeGreaterThan(0);
    expect(kerning.every(([, , value]) => value === 'normal')).toBe(true);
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
