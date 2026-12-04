import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));

import { QrRequestTable } from './QrRequestsTab.jsx';

const row = (id, over = {}) => ({ id, studentId: `s${id}`, displayName: `Learner ${id}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: '', requestedByName: 'Ava Adviser', status: 'pending', createdAt: Date.UTC(2026, 11, 4, 4), declineReason: '', blocker: null, inBatch: false, ...over });
const table = (props) => renderToStaticMarkup(React.createElement(QrRequestTable, { rows: [], filter: 'pending', busy: false, onApprove() {}, onDecline() {}, ...props }));

describe('QrRequestTable', () => {
  it('offers Approve and Decline on a waiting request', () => {
    const html = table({ rows: [row('1', { note: 'Fell in the river' })] });
    expect(html).toContain('Learner 1');
    expect(html).toContain('Lost');
    expect(html).toContain('Fell in the river');
    expect(html).toContain('Ava Adviser');
    expect(html).toContain('Dec 4, 2026');
    expect(html).toContain('Approve');
    expect(html).toContain('Decline');
  });
  it('suggests declining a request that can no longer be met, without Approve', () => {
    const html = table({ rows: [row('2', { blocker: 'not-in-class' })] });
    expect(html).toContain('Decline suggested');
    expect(html).not.toContain('>Approve<');
  });
  it('shows approved requests in the batch, and offers Add to batch again when one left it', () => {
    expect(table({ filter: 'approved', rows: [row('3', { status: 'approved', inBatch: true })] })).toContain('In saved batch');
    const html = table({ filter: 'approved', rows: [row('4', { status: 'approved', inBatch: false })] });
    expect(html).toContain('Not in batch');
    expect(html).toContain('Add to batch again');
  });
  it('shows the decline reason in history and no actions', () => {
    const html = table({ filter: 'declined', rows: [row('5', { status: 'declined', declineReason: 'Card found' })] });
    expect(html).toContain('Card found');
    expect(html).not.toContain('Approve');
  });
});
