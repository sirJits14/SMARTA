import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';

vi.mock('../../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

import { PassPagesResult, PassReadyList, pagesText } from './PassPrintView.jsx';

const ready = [{ id: 'r1', studentId: 'A', displayName: 'ABAD, BEN', hasPhoto: false }, { id: 'r2', studentId: 'B', displayName: 'CRUZ, CARLA', hasPhoto: true }];
const list = (props) => renderToStaticMarkup(createElement(PassReadyList, { ready, picked: new Set(), busy: false, error: '', onToggle() {}, onToggleAll() {}, onMake() {}, ...props }));
const button = (html, label) => html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] || '';

describe('PassReadyList', () => {
  it('lists approved passes, marks a missing photo and gives the printing reminder', () => {
    const html = list();
    for (const text of ['ABAD, BEN', 'CRUZ, CARLA', S.passReadyHint]) expect(html).toContain(text);
    expect(html.split(S.passRequestNoPhoto)).toHaveLength(2);
    expect(button(html, S.passPagesMake)).toContain('disabled=""');
  });
  it('says how many pages the choice makes', () => {
    const html = list({ picked: new Set(['r1']) });
    expect(html).toContain('1 pass on 1 page');
    expect(button(html, S.passPagesMake)).not.toContain('disabled=""');
    expect([1, 3, 4, 5].map(pagesText)).toEqual(['1 pass on 1 page', '3 passes on 1 page', '4 passes on 1 page', '5 passes on 2 pages']);
  });
  it('switches Select all to Clear selection', () => {
    expect(list()).toContain(`>${S.passReadySelectAll}<`);
    expect(list({ picked: new Set(['r1', 'r2']) })).toContain(`>${S.passReadyClear}<`);
  });
  it('locks everything while making pages and shows a failure beside the button', () => {
    const html = list({ picked: new Set(['r1']), busy: true, error: 'No connection.' });
    for (const box of html.match(/<input[^>]*>/g)) expect(box).toContain('disabled=""');
    expect(button(html, S.passPagesMaking)).toContain('disabled=""');
    expect(html).toContain('No connection.');
  });
  it('stops at 40', () => {
    const many = Array.from({ length: 42 }, (_, i) => ({ id: `r${i}`, studentId: `${i}`, displayName: `L ${i}`, hasPhoto: true }));
    const html = list({ ready: many, picked: new Set(many.slice(0, 40).map((r) => r.id)) });
    expect(html.match(/<input[^>]*>/g)[41]).toContain('disabled=""');
    expect(html).toContain('You can make up to 40 passes at a time.');
  });
  it('explains an empty list', () => {
    expect(list({ ready: [] })).toContain(S.passReadyEmpty);
  });
});

describe('PassPagesResult', () => {
  const result = (props) => renderToStaticMarkup(createElement(PassPagesResult, { made: { pages: [{ url: 'blob:1' }], pdf: {}, leftOut: [] }, printReady: true, busy: false, message: '', onSave() {}, onPrint() {}, ...props }));
  it('offers Save PDF and Print once the pages are ready', () => {
    const html = result();
    expect(button(html, S.passPagesSave)).not.toContain('disabled=""');
    expect(button(html, S.passPagesPrint)).not.toContain('disabled=""');
    expect(html).toContain('src="blob:1"');
    expect(button(result({ printReady: false }), S.passPagesPrint)).toContain('disabled=""');
  });
  it('names every learner left out, and offers nothing when no page was made', () => {
    const html = result({ made: { pages: [], pdf: null, leftOut: [{ requestId: 'r1', name: 'ABAD, BEN', text: S.passLeftPhoto }] } });
    expect(html).toContain(`ABAD, BEN: ${S.passLeftPhoto}`);
    expect(html).not.toContain('<button');
    expect(html).not.toContain(S.passPagesDone);
  });
});
