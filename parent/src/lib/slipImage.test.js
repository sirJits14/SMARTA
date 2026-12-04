import { describe, expect, it } from 'vitest';
import { slipContent, slipFileName, wrapLines, SLIP_PX } from './slipImage.js';

const slip = { studentId: 'S1', name: 'Cruz, Ana B.', lrn: '100000000001', sectionLabel: 'Grade 7 – Rizal', schoolYear: '2026-2027', code: 'K7M4P2XQ' };

describe('slipContent', () => {
  it('holds the same words and link as the SIMS slip, name in capitals', () => {
    expect(slipContent(slip, 'https://bnhs-parent.web.app')).toEqual({
      url: 'https://bnhs-parent.web.app/activate?c=K7M4P2XQ',
      name: 'CRUZ, ANA B.',
      meta: 'Grade 7 – Rizal · LRN 100000000001',
      code: 'K7M4-P2XQ',
      note: expect.stringContaining('Valid SY 2026-2027'),
    });
  });
});

describe('wrapLines', () => {
  const measure = (text) => text.length * 10;
  it('breaks between words to fit the width', () => {
    expect(wrapLines(measure, 'one two three four', 90)).toEqual(['one two', 'three', 'four']);
  });
  it('keeps a word longer than the width on its own line', () => {
    expect(wrapLines(measure, 'abcdefghijkl x', 50)).toEqual(['abcdefghijkl', 'x']);
  });
});

it('names the file by LRN and sizes the slip like SIMS (97 × 39 mm at 10 px/mm)', () => {
  expect(slipFileName(slip)).toBe('activation-slip-100000000001.png');
  expect(SLIP_PX).toEqual({ width: 970, height: 390 });
});
