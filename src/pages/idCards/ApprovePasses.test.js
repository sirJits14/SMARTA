import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ approveTempPassRequests: vi.fn() }));

import ApprovePasses, { approveSelected } from './ApprovePasses.jsx';

const h = React.createElement;
const r = (id, over = {}) => ({ id, studentId: `s${id}`, reason: 'new', method: 'self', ...over });
const nameOf = (x) => `NAME ${x.id}`;
const render = (over = {}) => renderToStaticMarkup(h(ApprovePasses, { selected: [], total: 2, allSelected: false, disabled: false, canApprove: true, nameOf, onToggleAll() {}, onDone() {}, ...over }));
const button = (html) => html.match(/<button[^>]*>Approve \(\d+\)<\/button>/)[0];

describe('approve controls', () => {
  it('counts the ticked requests and waits for one', () => {
    expect(button(render())).toContain('disabled=""');
    const ticked = button(render({ selected: [r('1'), r('2')] }));
    expect(ticked).toContain('>Approve (2)<');
    expect(ticked).not.toContain('disabled=""');
  });
  it('is held while the principal is missing or the tab is busy', () => {
    expect(button(render({ selected: [r('1')], canApprove: false }))).toContain('disabled=""');
    expect(button(render({ selected: [r('1')], disabled: true }))).toContain('disabled=""');
  });
  it('offers Select all only when something can be approved', () => {
    expect(render()).toContain('>Select all<');
    expect(render({ allSelected: true })).toContain('>Clear selection<');
    expect(render({ total: 0 })).toMatch(/disabled=""[^>]*>Select all</);
    expect(render()).not.toContain('Passes advisers will print');
  });
});

describe('approveSelected', () => {
  it('sends the ticked requests and says how many advisers can print', async () => {
    const approve = vi.fn(async () => ({ approved: [{ requestId: '1' }, { requestId: '2' }], skipped: [] }));
    expect(await approveSelected([r('1'), r('2')], nameOf, approve)).toEqual({ message: '2 passes approved. Their advisers were notified.', notApproved: [] });
    expect(approve).toHaveBeenCalledWith(['1', '2']);
  });
  it('names every learner that was not approved, with the reason', async () => {
    const approve = async () => ({ approved: [{ requestId: '1' }], skipped: [{ requestId: '2', studentId: '', reason: 'official-printed' }] });
    expect(await approveSelected([r('1'), r('2')], nameOf, approve)).toEqual({ message: '1 pass approved. The adviser was notified.',
      notApproved: [{ id: '2', text: 'Not approved: NAME 2 — official ID already issued' }] });
  });
  it('gives no success message when nothing was approved', async () => {
    const approve = async () => ({ approved: [], skipped: [{ requestId: '1', studentId: 's1', reason: 'not-pending' }] });
    expect((await approveSelected([r('1')], nameOf, approve)).message).toBe('');
  });
});
