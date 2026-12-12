import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ settings: null }));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn() }));
vi.mock('../../hooks/useCollection.js', () => ({ useDocResource: () => ({ data: fixture.settings, loading: false, error: null }) }));

import PassApproveTab from './PassApproveTab.jsx';

const h = React.createElement;
const learner = (id, lastName) => ({ id, lrn: `1000000000${id.slice(1)}`, firstName: 'Ana', lastName });
const students = [learner('s1', 'Abad'), learner('s2', 'Bautista'), learner('s3', 'Cruz')];
const request = (id, studentId, over = {}) => ({ id, studentId, displayName: 'x', lrn: '', sectionId: 'g8', sectionName: 'Rizal', gradeLevel: 8, reason: 'new', note: '',
  requestedByName: 'Ava Adviser', createdAt: Date.UTC(2026, 11, 4, 4), status: 'pending', hasPhoto: true, method: 'self', blocker: null, prepared: false, ...over });
const rows = [request('r1', 's1'), request('r2', 's2', { method: 'office' }), request('r3', 's3', { blocker: 'official-printed', reason: 'lost' })];
const pendingOf = (requests, over = {}) => ({ requests, truncated: false, loading: false, error: null, reload() {}, ...over });
const render = (me, pending = pendingOf(rows)) => renderToStaticMarkup(h(PassApproveTab, { me, students, pending }));
const row = (html, name) => html.match(new RegExp(`<tr>(?:(?!</tr>)[\\s\\S])*${name}(?:(?!</tr>)[\\s\\S])*</tr>`))?.[0] ?? '';

beforeEach(() => { fixture.settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV' }; });

describe('To approve', () => {
  it.each([[{ role: 'admin' }], [{ role: 'glc', gradeLevel: 8 }]])('lists only the passes advisers print, for %o to approve', (me) => {
    const html = render(me);
    expect(html).toContain('Advisers print these passes themselves after you approve them.');
    expect(html).toContain('ABAD, ANA');
    expect(html).not.toContain('BAUTISTA, ANA');
    expect(row(html, 'ABAD, ANA')).toContain('aria-label="Approve ABAD, ANA"');
    expect(html).not.toContain('aria-label="Select ');
    expect(html).toContain('>Select all<');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Approve \(0\)<\/button>/);
    expect(html).toContain('Dec 4, 2026');
  });
  it('suggests declining a request that can no longer be met, and keeps it from being ticked', () => {
    const cruz = row(render({ role: 'admin' }), 'CRUZ, ANA');
    expect(cruz).toContain('>Decline suggested<');
    expect(cruz).toContain('Official ID already issued');
    expect(cruz).toMatch(/<input[^>]*aria-label="Approve CRUZ, ANA"[^>]*disabled=""/);
    expect(cruz).toContain('>Decline<');
  });
  it('offers Decline on every row', () => {
    expect(row(render({ role: 'admin' }), 'ABAD, ANA')).toContain('>Decline<');
  });
  it('asks for the principal before approving', () => {
    fixture.settings = { principalName: '', principalTitle: '' };
    expect(render({ role: 'admin' })).toContain('Add the principal&#x27;s name and title in Settings before printing.');
    expect(render({ role: 'glc', gradeLevel: 8 })).toContain('Ask an administrator to add the principal&#x27;s name and title in Settings before printing.');
  });
  it('says when nothing waits for approval', () => {
    const html = render({ role: 'admin' }, pendingOf([rows[1]]));
    expect(html).toContain('No passes waiting for approval');
    expect(html).toContain('Requests from advisers who print their own passes appear here.');
    expect(html).toMatch(/disabled=""[^>]*>Select all</);
  });
  it('says when only the first 200 requests are shown', () => {
    expect(render({ role: 'admin' }, pendingOf(rows, { truncated: true }))).toContain('Only the first 200 requests are shown.');
  });
  it('keeps every control out of the printed page', () => {
    expect(render({ role: 'admin' })).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
});
