import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import { SlipReasonForm, SlipResult } from './NewSlipSheet.jsx';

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
