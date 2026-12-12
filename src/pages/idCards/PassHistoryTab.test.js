import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ listTempPassRequests: vi.fn(() => new Promise(() => {})), declineTempPassRequest: vi.fn() }));

import PassHistoryTab, { historyRows } from './PassHistoryTab.jsx';

const h = React.createElement;
const render = (me) => renderToStaticMarkup(h(PassHistoryTab, { me, students: [] }));
const labels = (html) => [...html.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g)].map((m) => m[1]);

describe('Temporary pass request history', () => {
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
});
