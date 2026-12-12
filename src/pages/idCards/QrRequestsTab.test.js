import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
const approvedList = vi.hoisted(() => ({ value: null, calls: [] }));
vi.mock('./useRequestList.js', () => ({ useRequestList: (...args) => {
  approvedList.calls.push(args);
  return approvedList.value ?? { requests: [], truncated: false, loading: true, error: null, reload() {} };
} }));
vi.mock('../../data/qrReprints.js', () => ({ listQrReprintRequests: vi.fn(() => new Promise(() => {})), approveQrReprint: vi.fn(), declineQrReprint: vi.fn() }));

import QrRequestsTab, { QrRequestTable, addSelectedToBatch, needsAction } from './QrRequestsTab.jsx';
import { listQrReprintRequests } from '../../data/qrReprints.js';

const h = React.createElement;
const row = (id, over = {}) => ({ id, studentId: `s${id}`, displayName: `Learner ${id}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: '', requestedByName: 'Ava Adviser', status: 'pending', createdAt: Date.UTC(2026, 11, 4, 4), declineReason: '', blocker: null, inBatch: false, ...over });
const tick = { checked: () => false, onToggle() {} };
const table = (props) => renderToStaticMarkup(h(QrRequestTable, { rows: [], filter: 'pending', busy: false, onApprove() {}, onDecline() {}, ...props }));

describe('QrRequestTable', () => {
  it('offers a tick box and Decline on a waiting request, with no Approve button', () => {
    const html = table({ rows: [row('1', { note: 'Fell in the river' })], tick });
    expect(html).toContain('Learner 1');
    expect(html).toContain('Lost');
    expect(html).toContain('Fell in the river');
    expect(html).toContain('Ava Adviser');
    expect(html).toContain('Dec 4, 2026');
    expect(html).toContain('aria-label="Select Learner 1"');
    expect(html).toContain('>Decline<');
    expect(html).not.toContain('>Approve<');
  });
  it('suggests declining a request that can no longer be met, and keeps it from being ticked', () => {
    const html = table({ rows: [row('2', { blocker: 'not-in-class' })], tick });
    expect(html).toContain('Decline suggested');
    expect(html).toMatch(/<input[^>]*aria-label="Select Learner 2"[^>]*disabled=""/);
  });
  it('shows approved requests in the batch, and offers Add to batch again when one left it', () => {
    expect(table({ filter: 'approved', rows: [row('3', { status: 'approved', inBatch: true })] })).toContain('In saved batch');
    const html = table({ filter: 'approved', rows: [row('4', { status: 'approved', inBatch: false })], tick });
    expect(html).toContain('Not in batch');
    expect(html).toContain('Add to batch again');
    expect(html).not.toContain('<input');
  });
  it('shows the decline reason in history and no actions', () => {
    const html = table({ filter: 'declined', readOnly: true, rows: [row('5', { status: 'declined', declineReason: 'Card found' })] });
    expect(html).toContain('Card found');
    expect(html).not.toContain('<button');
    expect(table({ filter: 'declined', rows: [row('5', { status: 'declined' })] })).not.toContain('<button');
  });
  it('shows approved history read-only, with the batch label and without Decline suggested', () => {
    const html = table({ filter: 'approved', readOnly: true, rows: [row('6', { status: 'approved', inBatch: false, blocker: 'inactive' })] });
    expect(html).toContain('Not in batch');
    expect(html).not.toContain('Decline suggested');
    expect(html).not.toContain('<button');
  });
});

describe('needsAction', () => {
  it('keeps approved requests that left the batch or can no longer be met', () => {
    const rows = [row('1', { inBatch: true }), row('2', { inBatch: false }), row('3', { inBatch: true, blocker: 'inactive' })];
    expect(needsAction(rows).map((r) => r.id)).toEqual(['2', '3']);
  });
});

describe('addSelectedToBatch', () => {
  const nameOf = (r) => r.displayName;
  it('adds every selected request and says how many', async () => {
    const approve = vi.fn(async () => ({ ok: true }));
    expect(await addSelectedToBatch([row('1'), row('2')], nameOf, approve)).toEqual({ message: '2 added to the Saved batch.', notAdded: [] });
    expect(approve.mock.calls).toEqual([['1'], ['2']]);
  });
  it('keeps going when one fails, and names it with the reason', async () => {
    const approve = async (id) => {
      if (id === '1') throw Object.assign(new Error('No LRN on record.'), { code: 'functions/failed-precondition' });
      return { ok: true };
    };
    expect(await addSelectedToBatch([row('1'), row('2')], nameOf, approve)).toEqual({ message: '1 added to the Saved batch.',
      notAdded: [{ id: '1', text: 'Not added: Learner 1 — No LRN on record.' }] });
  });
  it('gives no success message when nothing was added, and a plain reason for an unknown failure', async () => {
    const approve = async () => { throw new Error('network'); };
    expect(await addSelectedToBatch([row('1')], nameOf, approve)).toEqual({ message: '', notAdded: [{ id: '1', text: 'Not added: Learner 1 — please try again' }] });
  });
});

describe('Reprint requests tab', () => {
  const pendingOf = (requests, over = {}) => ({ requests, truncated: false, loading: false, error: null, reload() {}, ...over });
  const render = (pending) => renderToStaticMarkup(h(QrRequestsTab, { pending, onChanged() {} }));
  it('lists waiting requests with Select all and Add to Saved batch', () => {
    const html = render(pendingOf([row('1'), row('2', { blocker: 'no-lrn' })]));
    expect(html).toContain('Adding a learner to the Saved batch approves the request. Printing the batch closes it and tells the adviser.');
    expect(html).toContain('>Select all<');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Add to Saved batch \(0\)<\/button>/);
    expect(html).toContain('aria-label="Select Learner 1"');
    expect(html).toMatch(/<input[^>]*aria-label="Select Learner 2"[^>]*disabled=""/);
  });
  const approvedOf = (requests, over = {}) => ({ requests, truncated: false, loading: false, error: null, reload() {}, ...over });
  const inBatch = row('3', { status: 'approved', inBatch: true });
  afterEach(() => { approvedList.value = null; approvedList.calls.length = 0; });
  const cut = 'Only the first 200 requests are shown.';
  const fromApproved = (html) => html.slice(html.indexOf('>Approved: needs action</h2>'));
  it('asks for the approved requests', () => {
    render(pendingOf([]));
    expect(approvedList.calls).toEqual([[listQrReprintRequests, 'approved']]);
  });
  it('lists only the approved requests that need action', () => {
    approvedList.value = approvedOf([inBatch, row('4', { status: 'approved', inBatch: false })]);
    const html = render(pendingOf([]));
    expect(html).toContain('Approved: needs action');
    expect(html).toContain('Learner 4');
    expect(html).toContain('Add to batch again');
    expect(html).not.toContain('Learner 3');
  });
  it('leaves the second table out when every approved request is in the batch', () => {
    approvedList.value = approvedOf([inBatch]);
    const html = render(pendingOf([]));
    expect(html).not.toContain('Approved: needs action');
    expect(html).not.toContain(cut);
  });
  it('says the approved list is cut, inside its section, above the rows that need action', () => {
    approvedList.value = approvedOf([row('4', { status: 'approved', inBatch: false })], { truncated: true });
    const html = render(pendingOf([]));
    expect(html).toContain('>Approved: needs action</h2>');
    expect(fromApproved(html)).toContain(cut);
    expect(fromApproved(html)).toContain('Learner 4');
    expect(html.split(cut)).toHaveLength(2);
  });
  it('still says the approved list is cut when none of the first 200 needs action, with no empty table', () => {
    approvedList.value = approvedOf([inBatch], { truncated: true });
    const html = render(pendingOf([]));
    expect(html).toContain('>Approved: needs action</h2>');
    expect(fromApproved(html)).toContain(cut);
    expect(html).not.toContain('<table');
  });
  it('says when the approved requests could not be loaded', () => {
    approvedList.value = approvedOf([], { error: new Error('x') });
    expect(render(pendingOf([]))).toContain('Could not load the approved requests.');
  });
  it('says when nothing is waiting', () => {
    const html = render(pendingOf([]));
    expect(html).toContain('No reprint requests waiting');
    expect(html).toContain('QR reprint requests from class advisers appear here.');
    expect(html).toMatch(/disabled=""[^>]*>Select all</);
  });
  it('says when only the first 200 requests are shown', () => {
    expect(render(pendingOf([row('1')], { truncated: true }))).toContain('Only the first 200 requests are shown.');
  });
  it('offers Try again when the list failed', () => {
    expect(render(pendingOf([], { error: new Error('x') }))).toContain('Could not load the requests. Please try again.');
  });
});
