import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ settings: null, subscribed: [], approved: [] }));
vi.mock('../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../data/tempPasses.js', () => ({
  issueTempPasses: vi.fn(), revokeTempPass: vi.fn(), listTempPassRequests: vi.fn(() => new Promise(() => {})),
  fulfilTempPassRequests: vi.fn(), markTempPassRequestsPrinted: vi.fn(), declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn(),
}));
vi.mock('../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));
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

const h = React.createElement;
const page = (me) => renderToStaticMarkup(h(IDCardsPage, { me, schoolYear: '2026-2027' }));
const tabs = (html) => [...html.matchAll(/role="tab"[^>]*>([^<]*)</g)].map((m) => m[1]);
const selected = (html) => html.match(/role="tab"[^>]*aria-selected="true"[^>]*>([^<]*)</)?.[1];
const glc = { role: 'glc', gradeLevel: 8 };
let saved = '';

beforeEach(() => {
  fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' };
  fixture.subscribed = [];
  fixture.approved = [];
  saved = '';
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: () => {} });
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
