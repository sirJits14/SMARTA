import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import { SlipCloseConfirm, SlipReasonForm, SlipResult, SLIP_PRINTING, closeNeedsConfirm, startSlipPrinting } from './NewSlipSheet.jsx';

vi.mock('../../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

const form = (props) => renderToStaticMarkup(createElement(SlipReasonForm, {
  displayName: 'CRUZ, ANA B.', choice: '', other: '', busy: false, error: '', onChoice() {}, onOther() {}, onMake() {}, onClose() {}, ...props,
}));
const makeButton = (html) => html.match(/<button[^>]*class="p-btn p-btn--solid[^>]*>[^<]*<\/button>/)?.[0] || '';

describe('SlipReasonForm', () => {
  it('warns that the old slip stops working and linked parents stay linked', () => {
    expect(form()).toContain(S.newSlipWarning.replace('{name}', 'CRUZ, ANA B.'));
  });
  it('offers the four reasons and holds the button until one is chosen', () => {
    const html = form();
    for (const label of ['Lost', 'Damaged', 'Not received', 'Other']) expect(html).toContain(label);
    expect(makeButton(html)).toContain('disabled=""');
    expect(makeButton(form({ choice: 'lost' }))).not.toContain('disabled=""');
  });
  it('asks for text with Other and holds the button while it is empty', () => {
    expect(form()).not.toContain(S.newSlipOther);
    expect(form({ choice: 'other' })).toContain(S.newSlipOther);
    expect(makeButton(form({ choice: 'other', other: ' ' }))).toContain('disabled=""');
    expect(makeButton(form({ choice: 'other', other: 'Torn' }))).not.toContain('disabled=""');
  });
  it('shows the server refusal', () => {
    expect(form({ choice: 'lost', error: 'All guardian and adviser slots are linked.' })).toContain('All guardian and adviser slots are linked.');
  });
});

describe('SlipResult', () => {
  const slip = { studentId: 'S1', name: 'Cruz, Ana B.', lrn: '100000000001', sectionLabel: 'Grade 7 – Rizal', schoolYear: '2026-2027', code: 'K7M4P2XQ' };
  const result = (props) => renderToStaticMarkup(createElement(SlipResult, { slip, image: 'data:image/png;base64,AAAA', busy: false, message: '', imageError: false, onSave() {}, onPrint() {}, onClose() {}, ...props }));
  it('shows the code, says it is shown only now, and offers Save image and Print', () => {
    const html = result();
    expect(html).toContain('K7M4-P2XQ');
    expect(html).toContain(S.newSlipOnce);
    expect(html).toContain(S.newSlipSave);
    expect(html).toContain(S.newSlipPrint);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
  });
  it('still shows the code when the image failed', () => {
    const html = result({ image: '', imageError: true });
    expect(html).toContain('K7M4-P2XQ');
    expect(html).toContain(S.newSlipImageFailed);
    expect(html).not.toContain(S.newSlipSave);
  });
});

describe('closing the slip', () => {
  it('asks only while a slip is showing and it was neither saved nor printed', () => {
    expect(closeNeedsConfirm(null, false)).toBe(false);
    expect(closeNeedsConfirm({ code: 'K7M4P2XQ' }, false)).toBe(true);
    expect(closeNeedsConfirm({ code: 'K7M4P2XQ' }, true)).toBe(false);
  });
  it('offers Keep open and Close anyway with the warning', () => {
    const html = renderToStaticMarkup(createElement(SlipCloseConfirm, { onKeep() {}, onClose() {} }));
    expect(html).toContain('Close without saving? This code is not shown again.');
    expect(html).toContain('Keep open');
    expect(html).toContain('Close anyway');
  });
});

describe('startSlipPrinting', () => {
  const fakeDoc = () => {
    const classes = new Set(); const appended = [];
    return {
      classes, appended,
      documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
      createElement: () => { const el = { textContent: '', remove() { appended.splice(appended.indexOf(el), 1); } }; return el; },
      head: { appendChild: (el) => appended.push(el) },
    };
  };
  it('marks <html> and adds the page rule, then removes both on cleanup', () => {
    const doc = fakeDoc();
    const stop = startSlipPrinting(doc);
    expect(doc.classes.has(SLIP_PRINTING)).toBe(true);
    expect(doc.appended).toHaveLength(1);
    expect(doc.appended[0].textContent).toContain('@page');
    stop();
    expect(doc.classes.has(SLIP_PRINTING)).toBe(false);
    expect(doc.appended).toHaveLength(0);
  });
});
