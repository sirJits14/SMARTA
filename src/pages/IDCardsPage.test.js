import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ settings: null, subscribed: [], approved: [], lists: {}, listCalls: [], reload: null }));
vi.mock('../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../data/tempPasses.js', () => ({
  issueTempPasses: vi.fn(), revokeTempPass: vi.fn(), listTempPassRequests: vi.fn(() => new Promise(() => {})),
  fulfilTempPassRequests: vi.fn(), markTempPassRequestsPrinted: vi.fn(), declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn(),
}));
vi.mock('../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));
// Effects do not run in a server render, so the waiting lists come from the fixture. Only the waiting
// ('pending') lists have rows; a tab's own list (for example the approved reprints) stays empty.
vi.mock('./idCards/useRequestList.js', () => ({
  useRequestList: (load, status, enabled = true) => {
    fixture.listCalls.push({ load, status, enabled });
    const kind = load === listTempPassRequests ? 'passes' : load === listQrReprintRequests ? 'qr' : null;
    const given = enabled && status === 'pending' ? fixture.lists[kind] : null;
    return { status, requests: [], truncated: false, loading: false, error: null, reload: () => fixture.reload(kind), ...given };
  },
}));
vi.mock('../data/photos.js', () => ({ getStudentPhoto: vi.fn(), photoDataUrl: vi.fn() }));
vi.mock('../data/idCards.js', () => ({ markIdCardsPrinted: vi.fn(), addToIdCardBatch: vi.fn(), removeFromIdCardBatch: vi.fn(), clearIdCardBatch: vi.fn(), markBatchPrinted: vi.fn(), addApprovedToBatch: vi.fn(), dismissApproved: vi.fn() }));
vi.mock('../hooks/useCollection.js', () => ({
  useDocResource: () => ({ data: fixture.settings, loading: false, error: null }),
  useCollectionResource: (path) => { fixture.subscribed.push(['all', path]); return { data: [], loading: false, error: null }; },
  useSchoolYearEnrollments: () => { fixture.subscribed.push(['all', 'enrollments']); return { data: [], loading: false, error: null }; },
  useStaffCollectionResource: (path, { me }) => { fixture.subscribed.push(['staff', path, me?.role]); return { data: [], loading: false, error: null }; },
  useSharedQueryResource: (key) => { fixture.subscribed.push(['query', key]); return { data: key === 'id_card_approved|all' ? fixture.approved : [], loading: false, error: null }; },
}));

import IDCardsPage from './IDCardsPage.jsx';
import { listTempPassRequests } from '../data/tempPasses.js';
import { listQrReprintRequests } from '../data/qrReprints.js';

const h = React.createElement;
const page = (me) => renderToStaticMarkup(h(IDCardsPage, { me, schoolYear: '2026-2027' }));
const tabs = (html) => [...html.matchAll(/role="tab"[^>]*>([^<]*)</g)].map((m) => m[1]);
const selected = (html) => html.match(/role="tab"[^>]*aria-selected="true"[^>]*>([^<]*)</)?.[1];
const glc = { role: 'glc', gradeLevel: 8 };
let saved = '';
let stored = [];
const passRow = (id, over = {}) => ({ id, studentId: `s${id}`, displayName: `Learner ${id}`, lrn: `10000000000${id}`, gradeLevel: 8,
  sectionName: 'Rizal', reason: 'lost', note: '', requestedByName: 'Ava Adviser', hasPhoto: true, blocker: null, ...over });
// One the adviser prints (To approve) and two the office prints: one says so, one has no method.
const mixedPasses = () => [passRow('1', { method: 'self' }), passRow('2', { method: 'office' }), passRow('3')];
const qrRows = (n) => Array.from({ length: n }, (_, i) => passRow(`q${i}`, { inBatch: false }));
// The number beside a card type in the switch ('' when it shows none).
const groupTotal = (html, label) => html.match(new RegExp(`>${label}(?:<span class="sims-segment-count"><span class="sims-sr-only"> \\(</span>([^<]*)<span[^>]*>\\)</span></span>)?</button>`))?.[1] ?? '';
const pendingCalls = (load) => fixture.listCalls.filter((c) => c.load === load && c.status === 'pending').map((c) => c.enabled);

beforeEach(() => {
  fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' };
  fixture.subscribed = [];
  fixture.approved = [];
  fixture.lists = {};
  fixture.listCalls = [];
  fixture.reload = vi.fn();
  saved = '';
  stored = [];
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (key, value) => stored.push([key, value]) });
});
afterEach(() => vi.unstubAllGlobals());

describe('ID Cards page', () => {
  it('gives administrators the card type switch and opens To approve', () => {
    const html = page({ role: 'admin' });
    expect(html).toContain('aria-label="Card type"');
    expect(html).toMatch(/aria-pressed="false"[^>]*>Official QR ID</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Temporary pass</);
    expect(tabs(html)).toEqual(['To approve', 'To print', 'Print by section', 'Request history']);
    expect(selected(html)).toBe('To approve');
  });
  it('opens the official QR tabs for a browser that saved QR requests, with the new learners count', () => {
    saved = 'qr';
    fixture.approved = [{ id: 'a' }, { id: 'b' }];
    const html = page({ role: 'admin' });
    expect(tabs(html)).toEqual(['Reprint requests', 'New learners · 2', 'Saved batch', 'Print by section', 'Request history']);
    expect(selected(html)).toBe('Reprint requests');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Official QR ID<span class="sims-segment-count">/);
    expect(html).not.toContain('Adviser requests:');
  });
  it.each([
    [glc, ['To approve', 'To print', 'Print by section', 'Request history'], 'To approve'],
    [{ role: 'logistic' }, ['To print', 'Print by section', 'Request history'], 'To print'],
  ])('gives %o the temporary pass tabs only, from staff-scoped queries', (me, expected, landing) => {
    const html = page(me);
    expect(html).not.toContain('aria-label="Card type"');
    expect(tabs(html)).toEqual(expected);
    expect(selected(html)).toBe(landing);
    expect(fixture.subscribed.filter(([kind]) => kind === 'all')).toEqual([]);
    const staff = fixture.subscribed.filter(([kind]) => kind === 'staff');
    expect(staff.map(([, path]) => path).sort()).toEqual(['enrollments', 'sections', 'students', 'temp_passes']);
    expect(staff.every(([, , role]) => role === me.role)).toBe(true);
    // Only administrators may read the New learners collection.
    expect(fixture.subscribed.filter(([kind]) => kind === 'query')).toEqual([['query', 'id_card_approved|none']]);
  });
  it('opens a coordinator on To approve even when the browser saved an official card tab', () => {
    saved = 'qr-batch';
    expect(selected(page(glc))).toBe('To approve');
  });
  it('shows the adviser request switch above the temporary pass tabs', () => {
    fixture.settings = { ...fixture.settings, passRequestsEnabled: false };
    const html = page({ role: 'admin' });
    expect(html).toContain('>Adviser requests: Off<');
    expect(html.indexOf('Adviser requests: Off')).toBeLessThan(html.indexOf('role="tablist"'));
    expect(page({ role: 'logistic' })).toContain('>Adviser requests: Off<');
  });
  it('gives an academic coordinator no ID card tabs', () => {
    const html = page({ role: 'jhs_coord' });
    expect(tabs(html)).toEqual([]);
    expect(html).toContain('ID cards and temporary passes are handled by administrators, grade level coordinators and logistic operators.');
    expect(fixture.subscribed).toEqual([['query', 'id_card_approved|none']]);
  });
});

describe('ID Cards waiting counts', () => {
  it('splits the waiting passes between To approve and To print', () => {
    fixture.lists.passes = { requests: mixedPasses() };
    const html = page({ role: 'admin' });
    expect(tabs(html)).toEqual(['To approve · 1', 'To print · 2', 'Print by section', 'Request history']);
    expect(groupTotal(html, 'Temporary pass')).toBe('3');
  });
  it('counts the reprint requests and totals both card types for an administrator', () => {
    saved = 'qr-requests';
    fixture.approved = [{ id: 'a' }, { id: 'b' }];
    fixture.lists = { passes: { requests: mixedPasses() }, qr: { requests: qrRows(4) } };
    const html = page({ role: 'admin' });
    expect(tabs(html).slice(0, 2)).toEqual(['Reprint requests · 4', 'New learners · 2']);
    expect(groupTotal(html, 'Official QR ID')).toBe('6');
    expect(groupTotal(html, 'Temporary pass')).toBe('3');
  });
  it('marks a list cut at 200 with a plus, on its tab and in the total', () => {
    saved = 'qr-batch';
    fixture.lists = { passes: { requests: mixedPasses(), truncated: true }, qr: { requests: qrRows(200), truncated: true } };
    const html = page({ role: 'admin' });
    expect(tabs(html)[0]).toBe('Reprint requests · 200+');
    expect(groupTotal(html, 'Official QR ID')).toBe('200+');
    expect(groupTotal(html, 'Temporary pass')).toBe('3+');
    saved = 'pass-history';
    expect(tabs(page({ role: 'admin' })).slice(0, 2)).toEqual(['To approve · 1+', 'To print · 2+']);
  });
  it('shows no count for a list that failed to load', () => {
    const error = new Error('offline');
    saved = 'qr-batch';
    fixture.approved = [{ id: 'a' }];
    fixture.lists = { passes: { requests: mixedPasses(), error }, qr: { requests: qrRows(4), error } };
    const html = page({ role: 'admin' });
    expect(tabs(html).slice(0, 2)).toEqual(['Reprint requests', 'New learners · 1']);
    expect(groupTotal(html, 'Official QR ID')).toBe('1');
    expect(groupTotal(html, 'Temporary pass')).toBe('');
    saved = 'pass-history';
    expect(tabs(page({ role: 'admin' })).slice(0, 2)).toEqual(['To approve', 'To print']);
  });
  it.each([[glc, false], [{ role: 'logistic' }, false], [{ role: 'admin' }, true]])(
    'asks for the waiting reprint requests for %o: %s', (me, enabled) => {
      page(me);
      expect(pendingCalls(listQrReprintRequests)).toEqual([enabled]);
      expect(pendingCalls(listTempPassRequests)).toEqual([true]);
    });
});

// No DOM here: the page's element tree is taken from a server render and the switch's handlers are called.
describe('ID Cards card type switch', () => {
  const switchButtons = (me) => {
    let tree;
    const Probe = () => { tree = IDCardsPage({ me, schoolYear: '2026-2027' }); return tree; };
    renderToStaticMarkup(h(Probe));
    const find = (node) => Array.isArray(node) ? node.flatMap(find)
      : !React.isValidElement(node) ? []
      : node.props['aria-label'] === 'Card type' ? React.Children.toArray(node.props.children)
      : find(node.props.children);
    return find(tree);
  };
  it('stays on the open tab when its own card type is clicked, and opens the other at its first tab', () => {
    saved = 'pass-history';
    const [official, pass] = switchButtons({ role: 'admin' });
    pass.props.onClick();
    expect(stored).toEqual([]);
    expect(fixture.reload).not.toHaveBeenCalled();
    official.props.onClick();
    expect(stored).toEqual([['sims.idCards.tab', 'qr-requests']]);
    expect(fixture.reload.mock.calls).toEqual([['qr']]);
  });
});
