import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TempPassCard, TempPassSheets } from './TempPassPrintable.jsx';
import { TEMP_PASS_PRINT_STYLES } from '../pages/tempPassPrintLayout.js';
import { CARD_MM } from '../../shared/tempPassCard.js';

const h = React.createElement;
const props = {
  name: 'CRUZ, JUAN D.', sectionLine: 'GRADE 11 – RIZAL · STEM',
  photoSrc: 'data:image/jpeg;base64,AAAA', qrSrc: 'data:image/png;base64,BBBB', signatureSrc: 'data:image/png;base64,CCCC',
  principalName: 'Maria Santos', principalTitle: 'Principal IV',
};
const pass = (i) => ({ ...props, studentId: `s${i}`, code: `C${i}` });

describe('temporary pass card', () => {
  const html = (over) => renderToStaticMarkup(h(TempPassCard, { ...props, ...over }));
  it('prints the learner, the principal and the note', () => {
    const card = html();
    expect(card).toContain('viewBox="0 0 1176 2000"');
    expect(card).toContain('aria-label="Temporary ID pass for CRUZ, JUAN D."');
    for (const text of ['CRUZ, JUAN D.', 'GRADE 11 – RIZAL · STEM', 'MARIA SANTOS', 'PRINCIPAL IV', 'STUDENT’S TEMPORARY QR CODE:']) expect(card).toContain(`>${text}<`);
    expect(card).toContain('Note: This temporary ID pass is issued only');
    expect(card).not.toContain('LRN');
  });
  it('fills the photo area and stands the signature on the foot of its space', () => {
    expect(html()).toMatch(/<image href="data:image\/jpeg;base64,AAAA"[^>]*preserveAspectRatio="xMidYMid slice"/);
    expect(html()).toMatch(/<image href="data:image\/png;base64,CCCC"[^>]*preserveAspectRatio="xMidYMax meet"/);
    expect(html()).toContain('href="data:image/png;base64,BBBB"');
  });
  it('leaves the signature space empty when there is none', () => {
    for (const signatureSrc of ['', null, undefined]) expect(html({ signatureSrc }).match(/<image /g)).toHaveLength(3);
  });
  it('draws a dashed frame to attach a photo when the learner has none', () => {
    const card = html({ photoSrc: null });
    expect(card).toContain('stroke-dasharray="18 14"');
    expect(card).toContain('>Attach photo<');
    expect(card).not.toContain('xMidYMid slice');
  });
  it('uses the pass font with Arial behind it', () => {
    expect(html()).toMatch(/<text[^>]*font-family="&quot;SMARTA Pass&quot;, Arial, Helvetica, sans-serif"[^>]*>CRUZ, JUAN D\.<\/text>/);
  });
  it('gives each card its own gradients, so hiding one card never empties another', () => {
    const sheet = renderToStaticMarkup(h(TempPassSheets, { passes: [pass(1), pass(2)] }));
    const ids = [...sheet.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) { expect(id).toMatch(/^[\w-]+$/); expect(sheet).toContain(`fill="url(#${id})"`); }
  });
});

describe('temporary pass sheets', () => {
  it('puts four cards on each sheet and carries the print styles', () => {
    const html = renderToStaticMarkup(h(TempPassSheets, { passes: Array.from({ length: 11 }, (_, i) => pass(i)) }));
    expect(html.match(/class="temp-pass-sheet"/g)).toHaveLength(3);
    expect(html.match(/class="temp-pass-card"/g)).toHaveLength(11);
    expect(html).toContain('@page { size: A4; margin: 8mm }');
  });
});

describe('temporary pass print styles', () => {
  it('prints only the sheets at card size', () => {
    expect(TEMP_PASS_PRINT_STYLES).toContain('.app-sidebar, .app-topbar, .id-cards-controls, .id-cards-heading');
    expect(CARD_MM).toEqual({ width: 79.3, height: 134.8 });
    expect(TEMP_PASS_PRINT_STYLES).toContain('grid-template-columns: repeat(2, 79.3mm)');
    expect(TEMP_PASS_PRINT_STYLES).toContain('grid-auto-rows: 134.8mm');
    expect(TEMP_PASS_PRINT_STYLES).toContain('gap: 4mm');
    expect(TEMP_PASS_PRINT_STYLES).toMatch(/width: 79\.3mm;\s*height: 134\.8mm/);
    expect(TEMP_PASS_PRINT_STYLES).not.toContain('54mm');
    expect(TEMP_PASS_PRINT_STYLES).toContain('print-color-adjust: exact');
    expect(TEMP_PASS_PRINT_STYLES).toContain('.temp-pass-sheet:not(:last-child) { break-after: page; }');
  });
});

// Any change here changes the printed card in both apps.
describe('card artwork', () => {
  const sorted = (html) => html.replace(/<(\w+)((?:\s[\w:-]+="[^"]*")+)/g,
    (_, tag, attrs) => `<${tag} ${attrs.match(/[\w:-]+="[^"]*"/g).sort().join(' ')}`).replaceAll('><', '>\n<');
  const card = (over) => sorted(renderToStaticMarkup(h(TempPassCard, { ...props, ...over })));
  it('with a photo', () => { expect(card()).toMatchSnapshot(); });
  it('without a photo', () => { expect(card({ photoSrc: null })).toMatchSnapshot(); });
  it('without a signature', () => { expect(card({ signatureSrc: '' })).toMatchSnapshot(); });
  it('with long texts', () => {
    expect(card({ name: 'DELA CRUZ-VILLANUEVA, MARIA CRISTINA ANGELICA S. III', sectionLine: 'GRADE 12 – SAINT LORENZO RUIZ · TVL-ICT',
      principalName: 'Maria Cristina Dela Cruz-Villanueva' })).toMatchSnapshot();
  });
});
