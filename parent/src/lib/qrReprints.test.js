import { describe, expect, it } from 'vitest';
import S from '../strings.js';
import { qrItems, qrUnchosen, pruneQrPicks, qrBlockerText, qrRowDetail, QR_STATUS_LABEL } from './qrReprints.js';

const learners = [
  { studentId: 'S1', displayName: 'ABAD, BEN', blocker: null },
  { studentId: 'S2', displayName: 'CRUZ, CARLA', blocker: null },
  { studentId: 'S3', displayName: 'DIZON, DAN', blocker: 'not-printed' },
];

describe('qrItems', () => {
  it('sends only ticked, unblocked learners with Lost or Damaged', () => {
    expect(qrItems(learners, { S1: 'lost', S2: '', S3: 'damaged' })).toEqual([{ studentId: 'S1', reason: 'lost' }]);
  });
  it('counts ticked learners still missing a reason', () => {
    expect(qrUnchosen(learners, { S1: 'lost', S2: '' })).toBe(1);
  });
});

describe('pruneQrPicks', () => {
  it('unticks learners who became blocked or left, and keeps the same object when nothing changes', () => {
    const picks = { S1: 'lost' };
    expect(pruneQrPicks(picks, learners)).toBe(picks);
    expect(pruneQrPicks({ S1: 'lost', S3: 'lost', S9: 'lost' }, learners)).toEqual({ S1: 'lost' });
  });
});

it('labels blockers and statuses', () => {
  expect(qrBlockerText('not-printed')).toBe(S.qrBlockedNotPrinted);
  expect(qrBlockerText('mystery')).toBe(S.passBlockedOther);
  expect(qrBlockerText(null)).toBe('');
  expect(QR_STATUS_LABEL.approved).toBe(S.qrRequestApproved);
});

it('labels queued and printed cards', () => {
  expect(qrBlockerText('queued')).toBe('QR Code on its way');
  expect(QR_STATUS_LABEL.queued).toBe('Waiting for print');
  expect(QR_STATUS_LABEL.done).toBe('QR Code printing is done');
  expect(QR_STATUS_LABEL.printed).toBe('QR Code printing is done');
});

describe('qrRowDetail', () => {
  it('explains a queued row, dates a done row, and gives reason and note for a request', () => {
    expect(qrRowDetail({ kind: 'queued' })).toBe('Added by the ID office — no need to request.');
    expect(qrRowDetail({ kind: 'done', decidedAt: Date.parse('2026-12-07T09:00:00+08:00') })).toBe('Printed Mon 7 Dec');
    expect(qrRowDetail({ kind: 'request', reason: 'lost', note: 'On the bus' })).toBe(`${S.passRequestLost} · On the bus`);
  });
});
