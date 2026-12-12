import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.hoisted(() => ({ value: null }));
vi.mock('./useRequestList.js', () => ({ useRequestList: () => ({ error: null, reload() {}, ...list.value }) }));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ listTempPassRequests: vi.fn(() => new Promise(() => {})), declineTempPassRequest: vi.fn() }));

import PassHistoryTab, { historyRows } from './PassHistoryTab.jsx';

const h = React.createElement;
const render = (me) => renderToStaticMarkup(h(PassHistoryTab, { me, students: [] }));
const labels = (html) => [...html.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g)].map((m) => m[1]);

const row = (id, method, displayName) => ({
  id, method, displayName, studentId: `student-${id}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: 'Left on the bus', requestedByName: 'Ana Cruz', createdAt: Date.UTC(2026, 11, 1), hasPhoto: true,
});
const ROWS = [row('1', 'self', 'Self Printed Learner'), row('2', 'office', 'Office Printed Learner')];
const loaded = (truncated = false) => { list.value = { requests: ROWS, truncated, loading: false }; };

describe('Temporary pass request history', () => {
  beforeEach(() => { list.value = { requests: [], truncated: false, loading: true }; });
  it.each([[{ role: 'admin' }], [{ role: 'glc', gradeLevel: 8 }]])('gives %o Approved, Printed and Declined, starting with Approved', (me) => {
    const html = render(me);
    expect(labels(html)).toEqual(['Approved: adviser can print', 'Printed', 'Declined']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Approved: adviser can print</);
  });
  it('gives a logistic operator Printed and Declined, starting with Printed', () => {
    const html = render({ role: 'logistic' });
    expect(labels(html)).toEqual(['Printed', 'Declined']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Printed</);
  });
  it('leaves out requests advisers print for a logistic operator', () => {
    const rows = [{ id: '1', method: 'self' }, { id: '2', method: 'office' }, { id: '3' }];
    expect(historyRows(rows, { role: 'logistic' }).map((r) => r.id)).toEqual(['2', '3']);
    expect(historyRows(rows, { role: 'admin' })).toBe(rows);
  });
  it('shows loading while the list arrives, and has no actions', () => {
    const html = render({ role: 'admin' });
    expect(html).toContain('Loading requests…');
    expect(html).not.toMatch(/>Decline</);
    expect(html).not.toContain('aria-label="Decline');
    expect(html).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
  it.each([[{ role: 'admin' }], [{ role: 'logistic' }]])('shows %o a loaded table whose only buttons are the status filters', (me) => {
    loaded();
    const html = render(me);
    expect(html).toContain('<table');
    expect(html).not.toContain('type="checkbox"');
    expect(html.match(/<button\b/g)).toHaveLength(labels(html).length);
    expect(html).not.toContain('Only the first 200 requests are shown.');
  });
  it('shows an administrator both rows and a logistic operator only the office row', () => {
    loaded();
    const admin = render({ role: 'admin' });
    expect(admin).toContain('Self Printed Learner');
    expect(admin).toContain('Office Printed Learner');
    const logistic = render({ role: 'logistic' });
    expect(logistic).not.toContain('Self Printed Learner');
    expect(logistic).toContain('Office Printed Learner');
  });
  it('says when the list is cut off', () => {
    loaded(true);
    expect(render({ role: 'admin' })).toContain('Only the first 200 requests are shown.');
  });
});
