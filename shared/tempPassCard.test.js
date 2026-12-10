import { describe, expect, it } from 'vitest';
import { CARD, CARD_MM, PAGE_MM, PASSES_PER_SHEET, SLOTS_MM, passCardShapes } from './tempPassCard.js';

const pass = { name: 'CRUZ, JUAN D.', sectionLine: 'GRADE 11 – RIZAL · STEM', lrn: '123456789012', principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV', hasPhoto: true };
const images = (shapes) => shapes.filter((s) => s.type === 'image').map((s) => s.image);
const texts = (shapes) => shapes.filter((s) => s.type === 'text').map((s) => s.text);

describe('page positions', () => {
  it('places four cards two by two, centred across A4 with 8 mm above', () => {
    expect(SLOTS_MM).toHaveLength(PASSES_PER_SHEET);
    expect(SLOTS_MM[0]).toEqual({ x: 18, y: 8 });
    expect(SLOTS_MM[1]).toEqual({ x: 107, y: 8 });
    expect(SLOTS_MM[2].x).toBe(18);
    expect(SLOTS_MM[2].y).toBeCloseTo(146.8, 6);
    const last = SLOTS_MM[3];
    expect(PAGE_MM.width - last.x - CARD_MM.width).toBeCloseTo(18, 6);
    expect(last.y + CARD_MM.height).toBeLessThan(PAGE_MM.height - 8);
  });
  it('keeps the photo area one inch wide', () => {
    const photo = passCardShapes(pass).find((s) => s.image === 'photo');
    expect((photo.width * CARD_MM.width) / CARD.width).toBeCloseTo(25.4, 0);
  });
});

describe('passCardShapes', () => {
  it('starts with the card background and draws the QR over its white square', () => {
    const shapes = passCardShapes(pass);
    expect(shapes[0]).toMatchObject({ type: 'rect', width: CARD.width, height: CARD.height });
    expect(shapes.findIndex((s) => s.image === 'qr')).toBeGreaterThan(shapes.findIndex((s) => s.type === 'rect' && s.width === 250));
  });
  it('holds the learner and the principal, in capitals', () => {
    expect(texts(passCardShapes(pass))).toEqual(expect.arrayContaining(['CRUZ, JUAN D.', 'GRADE 11 – RIZAL · STEM', 'LRN: 123456789012', 'PAUL O. ORONG', 'SECONDARY PRINCIPAL IV', 'BNHS ID PASS']));
  });
  it('swaps the photo for a dashed frame when there is none', () => {
    expect(images(passCardShapes(pass))).toEqual(['logo', 'photo', 'qr']);
    const shapes = passCardShapes({ ...pass, hasPhoto: false });
    expect(images(shapes)).toEqual(['logo', 'qr']);
    expect(texts(shapes)).toContain('Attach 1×1 photo');
    expect(shapes.find((s) => s.dash)).toMatchObject({ x: 209, y: 190, width: 177, height: 177 });
  });
  it('pins a long name to its box', () => {
    const long = passCardShapes({ ...pass, name: 'A'.repeat(60) }).find((s) => s.text === 'A'.repeat(60));
    expect(long).toMatchObject({ maxWidth: 551, pinned: true });
  });
});
