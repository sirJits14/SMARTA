import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.hoisted(() => ({ value: null, hook: vi.fn() }));
vi.mock('./useRequestList.js', () => ({
  useRequestList: (...args) => { list.hook(...args); return { error: null, reload() {}, ...list.value }; },
}));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));

import { listQrReprintRequests } from '../../data/qrReprints.js';
import QrHistoryTab from './QrHistoryTab.jsx';

const render = () => renderToStaticMarkup(React.createElement(QrHistoryTab));
const labels = (html) => [...html.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]*)</g)].map((m) => m[1]);

const row = (id, status, extra) => ({
  id, status, displayName: `Learner ${status}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: 'Left on the bus', requestedByName: 'Ana Cruz', createdAt: Date.UTC(2026, 11, 1), ...extra,
});
const ROWS = [row('1', 'approved', { inBatch: false }), row('2', 'printed'), row('3', 'declined', { declineReason: 'Card was found' })];
const loaded = (truncated = false) => { list.value = { requests: ROWS, truncated, loading: false }; };

describe('QR request history', () => {
  beforeEach(() => { list.hook.mockClear(); list.value = { requests: [], truncated: false, loading: true }; });
  it('starts with Approved and offers Printed and Declined, with no actions', () => {
    const html = render();
    expect(labels(html)).toEqual(['Approved: in Saved batch', 'Printed', 'Declined']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Approved: in Saved batch</);
    expect(html).toContain('Loading requests…');
    expect(html).toMatch(/^<div class="[^"]*id-cards-controls/);
  });
  it('asks for the approved requests first', () => {
    render();
    expect(list.hook).toHaveBeenCalledWith(listQrReprintRequests, 'approved');
  });
  it('shows a loaded table whose only buttons are the status filters', () => {
    loaded();
    const html = render();
    expect(html).toContain('<table');
    expect(html).not.toContain('type="checkbox"');
    expect(html.match(/<button\b/g)).toHaveLength(labels(html).length);
    expect(html).not.toContain('Only the first 200 requests are shown.');
  });
  it('says when the list is cut off', () => {
    loaded(true);
    expect(render()).toContain('Only the first 200 requests are shown.');
  });
});
