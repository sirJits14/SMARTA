import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ settings: null }));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({
  issueTempPasses: vi.fn(), listTempPassRequests: vi.fn(() => new Promise(() => {})),
  fulfilTempPassRequests: vi.fn(), markTempPassRequestsPrinted: vi.fn(), declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn(),
}));
vi.mock('../../data/photos.js', () => ({ getStudentPhoto: vi.fn(), photoDataUrl: vi.fn() }));
vi.mock('../../hooks/useCollection.js', () => ({
  useDocResource: () => ({ data: fixture.settings, loading: false, error: null }),
}));

import PassPrintTab from './PassPrintTab.jsx';

const h = React.createElement;
const schoolYear = '2026-2027';
const sections = [{ id: 'g8', gradeLevel: 8, name: 'Rizal', schoolYear }, { id: 'g11', gradeLevel: 11, name: 'Luna', strand: 'STEM', schoolYear }];
const learner = (id, lastName, over = {}) => ({ id, lrn: `1000000000${id.slice(1)}`, firstName: 'Ana', lastName, sex: 'F', status: 'active', photo: { path: `student_photos/${id}.jpg` }, ...over });
const students = [learner('s1', 'Abad'), learner('s2', 'Bautista', { photo: null }), learner('s3', 'Cruz'), learner('s4', 'Diaz')];
const enrollments = students.map((s) => ({ studentId: s.id, sectionId: s.id === 's4' ? 'g11' : 'g8', gradeLevel: s.id === 's4' ? 11 : 8, schoolYear, status: 'enrolled' }));
const request = (id, studentId, over = {}) => {
  const s = students.find((x) => x.id === studentId);
  return { id, studentId, displayName: `${s.firstName} ${s.lastName}`, lrn: s.lrn, sectionId: 'g8', sectionName: 'Rizal', gradeLevel: 8, reason: 'new', note: '',
    requestedByName: 'Ava Adviser', createdAt: 1, status: 'pending', hasPhoto: !!s.photo, blocker: null, prepared: false, ...over };
};
const requests = [
  request('r1', 's1', { note: 'Lost on the bus' }),
  request('r2', 's2', { reason: 'lost' }),
  request('r3', 's3', { reason: 'damaged', blocker: 'official-printed' }),
  request('r4', 's4', { reason: 'damaged', sectionId: 'g11', sectionName: 'Luna', gradeLevel: 11, prepared: true }),
];
const pendingOf = (rows, over = {}) => ({ requests: rows, truncated: false, loading: false, error: null, reload: () => {}, ...over });
const render = (me, pending = pendingOf(requests)) => renderToStaticMarkup(h(PassPrintTab, {
  me, schoolYear, sections, enrollments, students, passes: [], pending,
}));
const row = (html, name) => html.match(new RegExp(`<tr>(?:(?!</tr>)[\\s\\S])*${name}(?:(?!</tr>)[\\s\\S])*</tr>`))?.[0] ?? '';

beforeEach(() => { fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' }; });

describe('To print', () => {
  it.each([[{ role: 'logistic' }], [{ role: 'glc', gradeLevel: 8 }], [{ role: 'admin' }]])('lists the passes the office prints for %o, with reason, adviser, note and photo', (me) => {
    const html = render(me);
    expect(html).toContain('The office prints these. Mark them as printed once the passes are out.');
    for (const header of ['Name', 'LRN', 'Section', 'Reason', 'Requested by', 'Note', 'Photo']) expect(html).toContain(`>${header}</th>`);
    expect(row(html, 'ABAD, ANA')).toContain('>New pass<');
    expect(row(html, 'BAUTISTA, ANA')).toContain('>Lost<');
    expect(row(html, 'CRUZ, ANA')).toContain('>Damaged<');
    expect(row(html, 'ABAD, ANA')).toContain('Ava Adviser');
    expect(row(html, 'ABAD, ANA')).toContain('Lost on the bus');
    expect(row(html, 'ABAD, ANA')).toContain('>Yes<');
    expect(row(html, 'BAUTISTA, ANA')).toContain('>No photo<');
    expect(row(html, 'ABAD, ANA')).toContain('Grade 8 - Rizal');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Prepare passes \(0\)<\/button>/);
    expect(html).not.toContain('Mark as printed');
    expect(html).not.toContain('aria-label="Show requests"');
    expect(html).not.toContain('Adviser requests:');
  });
  it('leaves out the passes advisers print', () => {
    const html = render({ role: 'admin' }, pendingOf([request('r1', 's1', { method: 'self' }), request('r2', 's2', { method: 'office' })]));
    expect(html).not.toContain('ABAD, ANA');
    expect(row(html, 'BAUTISTA, ANA')).toContain('aria-label="Select BAUTISTA, ANA"');
    expect(html).not.toContain('Adviser will print');
    expect(html).not.toContain('>Approve (');
  });
  it('suggests declining a request that can no longer be met, and keeps it from being ticked', () => {
    const html = render({ role: 'logistic' });
    const cruz = row(html, 'CRUZ, ANA');
    expect(cruz).toContain('>Decline suggested<');
    expect(cruz).toContain('Official ID already issued');
    expect(cruz).toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
    expect(cruz).toContain('>Decline<');
    expect(row(html, 'ABAD, ANA')).not.toMatch(/<input[^>]*disabled=""/);
    expect(row(html, 'ABAD, ANA')).toContain('>Decline<');
  });
  it('shows a prepared request as prepared, without Decline, and keeps it printable', () => {
    const diaz = row(render({ role: 'logistic' }), 'DIAZ, ANA');
    expect(diaz).toContain('>Prepared<');
    expect(diaz).not.toContain('>Decline<');
    expect(diaz).not.toContain('Decline suggested');
    expect(diaz).not.toMatch(/<input[^>]*disabled=""/);
  });
  it('suggests declining a prepared request that can no longer be met, and keeps it from being ticked', () => {
    const html = render({ role: 'logistic' }, pendingOf([request('r3', 's3', { blocker: 'not-in-class', prepared: true })]));
    expect(html).toContain('>Decline suggested<');
    expect(html).toContain('>Decline<');
    expect(html).toContain('>Prepared<');
    expect(html).toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
  });
  it('says when only the first 200 requests are shown', () => {
    expect(render({ role: 'logistic' })).not.toContain('first 200');
    expect(render({ role: 'logistic' }, pendingOf(requests, { truncated: true }))).toContain('Only the first 200 requests are shown.');
  });
  it('says when nothing is waiting to print', () => {
    const html = render({ role: 'logistic' }, pendingOf([]));
    expect(html).toContain('No passes to print');
    expect(html).toContain('Requests the office prints appear here.');
  });
  it('asks for the principal before preparing', () => {
    fixture.settings = { principalName: '', principalTitle: '' };
    expect(render({ role: 'logistic' })).toContain('Ask an administrator to add the principal&#x27;s name and title in Settings before printing.');
    expect(render({ role: 'admin' })).toContain('Add the principal&#x27;s name and title in Settings before printing.');
  });
  it('keeps every control out of the printed page', () => {
    expect(render({ role: 'logistic' })).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
});
