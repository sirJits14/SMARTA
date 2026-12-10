import { describe, expect, it } from 'vitest';
import { CARD, CARD_MM, PAGE_MM, PASSES_PER_SHEET, PASS_QR_OPTIONS, SLOTS_MM, fitFontSize, passCardShapes } from './tempPassCard.js';

const pass = { name: 'CRUZ, JUAN D.', sectionLine: 'GRADE 11 – RIZAL · STEM', lrn: '123456789012', principalName: 'Maria Santos', principalTitle: 'Principal IV', hasPhoto: true, hasSignature: true };
const images = (shapes) => shapes.filter((s) => s.type === 'image').map((s) => s.image);
const texts = (shapes) => shapes.filter((s) => s.type === 'text').map((s) => s.text);
const mm = (units) => (units * CARD_MM.width) / CARD.width;

describe('page positions', () => {
  it('places four cards two by two, centred across A4 with 8 mm above', () => {
    expect(SLOTS_MM).toHaveLength(PASSES_PER_SHEET);
    expect(SLOTS_MM[0].x).toBeCloseTo(23.7, 6);
    expect(SLOTS_MM[0].y).toBe(8);
    expect(SLOTS_MM[1].x).toBeCloseTo(107, 6);
    expect(SLOTS_MM[2].y).toBeCloseTo(146.8, 6);
    const last = SLOTS_MM[3];
    expect(PAGE_MM.width - last.x - CARD_MM.width).toBeCloseTo(23.7, 6);
    expect(last.y + CARD_MM.height).toBeLessThan(PAGE_MM.height - 8);
  });
  it('keeps the artwork’s proportions', () => {
    expect(CARD_MM.width / CARD_MM.height).toBeCloseTo(CARD.width / CARD.height, 3);
  });
});

describe('passCardShapes', () => {
  it('starts with the card background and holds the learner and the principal, in capitals', () => {
    const shapes = passCardShapes(pass);
    expect(shapes[0]).toMatchObject({ type: 'rect', width: CARD.width, height: CARD.height });
    expect(texts(shapes)).toEqual(expect.arrayContaining(['BUKIDNON NATIONAL', 'HIGH SCHOOL', 'CRUZ, JUAN D.', 'GRADE 11 – RIZAL · STEM', 'STUDENT’S TEMPORARY QR CODE:', 'MARIA SANTOS', 'PRINCIPAL IV']));
    expect(texts(shapes).filter((t) => t === 'TEMPORARY ID PASS')).toHaveLength(2);
  });
  it('never shows the LRN', () => { expect(JSON.stringify(passCardShapes(pass))).not.toContain('123456789012'); });
  it('draws the photo as a square of about 40 mm in the middle', () => {
    const photo = passCardShapes(pass).find((s) => s.image === 'photo');
    expect(photo.width).toBe(photo.height);
    expect(mm(photo.width)).toBeCloseTo(40.5, 0);
    expect(photo.x + photo.width / 2).toBe(CARD.width / 2);
  });
  it('swaps the photo for a frame to attach one', () => {
    const shapes = passCardShapes({ ...pass, hasPhoto: false });
    expect(images(shapes)).toEqual(['logo', 'qr', 'signature']);
    expect(texts(shapes)).toEqual(expect.arrayContaining(['Attach photo', '1.5 × 1.5 in']));
    const photo = passCardShapes(pass).find((s) => s.image === 'photo');
    expect(shapes.find((s) => s.dash)).toMatchObject({ x: photo.x, y: photo.y, width: photo.width, height: photo.height });
  });
  it('draws the QR inside its frame, with two modules of white around the code', () => {
    const shapes = passCardShapes(pass);
    const qr = shapes.find((s) => s.image === 'qr');
    const frame = shapes.find((s) => s.type === 'rect' && s.stroke === '#000000');
    expect(shapes.indexOf(qr)).toBeGreaterThan(shapes.indexOf(frame));
    expect(qr.x).toBe(frame.x + frame.strokeWidth / 2);
    expect(qr.width).toBe(frame.width - frame.strokeWidth);
    expect(PASS_QR_OPTIONS.margin).toBe(2);
    expect(mm(frame.width + frame.strokeWidth)).toBeCloseTo(31.4, 1);
  });
  it('rests the signature above the title, and leaves the space empty without one', () => {
    const shapes = passCardShapes(pass);
    const signature = shapes.find((s) => s.image === 'signature');
    const title = shapes.find((s) => s.text === 'PRINCIPAL IV');
    expect(signature).toMatchObject({ width: 440, height: 240, fit: 'bottom' });
    expect(signature.y + signature.height).toBeLessThanOrEqual(title.y - title.fontSize * 0.7);
    const without = passCardShapes({ ...pass, hasSignature: false });
    expect(images(without)).toEqual(['logo', 'photo', 'qr']);
    expect(without).toEqual(shapes.filter((s) => s !== signature));
  });
  it('keeps every text box on the card', () => {
    for (const s of passCardShapes({ ...pass, hasPhoto: false }).filter((x) => x.type === 'text' && x.maxWidth && !x.rotate)) {
      const left = s.anchor === 'middle' ? s.x - s.maxWidth / 2 : s.x;
      expect(left).toBeGreaterThanOrEqual(20);
      expect(left + s.maxWidth).toBeLessThanOrEqual(CARD.width - 20);
    }
  });
});

describe('fitFontSize', () => {
  it('keeps the size when the text fits', () => {
    expect(fitFontSize('JUAN', 1060, 104)).toBe(104);
    expect(fitFontSize('', 1060, 104)).toBe(104);
  });
  it('shrinks a long text, but not below the smallest size', () => {
    expect(fitFontSize('X'.repeat(20), 1060, 104)).toBeCloseTo(1060 / (20 * 0.72), 6);
    expect(fitFontSize('X'.repeat(80), 1060, 104)).toBeCloseTo(104 * 0.45, 6);
  });
});
