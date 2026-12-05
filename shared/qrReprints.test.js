import { describe, expect, it } from 'vitest';
import { qrReprintBlocker, qrReadyNotice, qrDeclinedNotice, QR_REPRINT_REASONS, MAX_OPEN_QR_REPRINTS } from './qrReprints.js';

const year = '2026-2027';
const printed = { lrn: '100000000001', status: 'active', idCard: { printedAt: 1, lrn: '100000000001' } };
const enrollment = { status: 'enrolled', sectionId: 'SEC1', schoolYear: year };
const blocker = (over = {}) => qrReprintBlocker({ student: printed, enrollment, sectionId: 'SEC1', schoolYear: year, openRequest: false, ...over });

describe('qrReprintBlocker', () => {
  it('allows a learner of the class whose card was printed for the current LRN', () => {
    expect(blocker()).toBeNull();
  });
  it('refuses a learner outside the class or year', () => {
    expect(blocker({ enrollment: { ...enrollment, sectionId: 'SEC2' } })).toBe('not-in-class');
    expect(blocker({ enrollment: { ...enrollment, schoolYear: '2025-2026' } })).toBe('not-in-class');
    expect(blocker({ student: undefined })).toBe('not-in-class');
  });
  it('refuses an inactive learner or one with no LRN', () => {
    expect(blocker({ student: { ...printed, status: 'dropped' } })).toBe('inactive');
    expect(blocker({ student: { ...printed, lrn: ' ' } })).toBe('no-lrn');
  });
  it('allows a learner with no SIMS print record, or one printed for an old LRN', () => {
    expect(blocker({ student: { ...printed, idCard: undefined } })).toBeNull();
    expect(blocker({ student: { ...printed, idCard: { printedAt: 1, lrn: '999' } } })).toBeNull();
  });
  it('refuses a learner who already has an open request', () => {
    expect(blocker({ openRequest: true })).toBe('already-requested');
  });
  it('refuses a learner whose card is queued in SIMS, unless a real request already explains it', () => {
    expect(blocker({ queued: true })).toBe('queued');
    expect(blocker({ queued: true, openRequest: true })).toBe('already-requested');
    expect(blocker({ queued: true, student: { ...printed, lrn: '' } })).toBe('no-lrn');
  });
});

describe('notices', () => {
  it('names the pick-up place when there is one', () => {
    expect(qrReadyNotice({ name: 'Ana Cruz', place: ' the Guidance Office ' }))
      .toEqual({ title: 'QR card ready', body: 'QR card for Ana Cruz is ready for pick-up at the Guidance Office.' });
    expect(qrReadyNotice({ name: 'Ana Cruz', place: '' }).body).toBe('QR card for Ana Cruz is ready for pick-up.');
  });
  it('gives the decline reason', () => {
    expect(qrDeclinedNotice({ name: 'Ana Cruz', reason: 'Card found' })).toEqual({ title: 'QR reprint request declined', body: 'Ana Cruz: Card found' });
  });
  it('fixes the reasons and the open limit', () => {
    expect(QR_REPRINT_REASONS).toEqual(['lost', 'damaged']);
    expect(MAX_OPEN_QR_REPRINTS).toBe(40);
  });
});
