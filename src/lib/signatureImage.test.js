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
