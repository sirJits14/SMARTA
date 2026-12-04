import { describe, expect, it } from 'vitest';
import S from '../strings.js';
import { qrItems, qrUnchosen, pruneQrPicks, qrBlockerText, QR_STATUS_LABEL } from './qrReprints.js';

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
