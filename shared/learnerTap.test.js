import { describe, expect, it } from 'vitest';
import { latestTap, gateTap, compareLearners } from './learnerTap.js';

const TODAY = '2026-12-04';

describe('latestTap', () => {
  it('takes the last of today\'s events', () => {
    const summary = { today: { date: TODAY, events: [{ kind: 'in', time: '07:10' }, { kind: 'out', time: '16:32' }] }, recent: [] };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'out', date: TODAY, time: '16:32' });
  });
  it('reads older summaries that only keep firstIn and lastOut', () => {
    const summary = { today: { date: TODAY, status: 'in', firstIn: { time: '07:10' }, lastOut: { time: '06:50' } } };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'in', date: TODAY, time: '07:10' });
  });
  it('falls back to the newest tap before today', () => {
    const summary = {
      today: { date: '2026-12-03', events: [{ kind: 'out', time: '16:32' }] },
      recent: [{ kind: 'out', scannedDate: '2026-12-03', scannedTime: '16:32' }, { kind: 'in', scannedDate: '2026-12-03', scannedTime: '07:05' }],
    };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'out', date: '2026-12-03', time: '16:32' });
  });
  it('skips today\'s entries in recent when today has no events', () => {
    const summary = {
      today: { date: TODAY, events: [] },
      recent: [{ kind: 'in', scannedDate: TODAY, scannedTime: '07:00' }, { kind: 'in', scannedDate: '2026-12-02', scannedTime: '06:58' }],
    };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'in', date: '2026-12-02', time: '06:58' });
  });
  it('skips malformed entries', () => {
    const summary = { recent: [{ kind: 'x', scannedDate: '2026-12-03', scannedTime: '16:32' }, { kind: 'out', scannedDate: '2026-12-01', scannedTime: '16:00' }] };
    expect(latestTap(summary, TODAY)).toEqual({ kind: 'out', date: '2026-12-01', time: '16:00' });
  });
  it('is null when the learner never tapped', () => {
    expect(latestTap(null, TODAY)).toBeNull();
    expect(latestTap({}, TODAY)).toBeNull();
    expect(latestTap({ today: { date: TODAY, events: [] }, recent: [] }, TODAY)).toBeNull();
  });
});

describe('gateTap', () => {
  it('takes the latest gate time of the day', () => {
    expect(gateTap({ timeIn: '07:10', timeOut: '11:58', pmTimeIn: '12:50', pmTimeOut: null }, '2026-12-01'))
      .toEqual({ kind: 'in', date: '2026-12-01', time: '12:50' });
    expect(gateTap({ timeIn: '07:10', timeOut: '16:00' }, '2026-12-01')).toEqual({ kind: 'out', date: '2026-12-01', time: '16:00' });
  });
  it('is null with no gate times', () => {
    expect(gateTap({ timeIn: null, timeOut: null }, '2026-12-01')).toBeNull();
    expect(gateTap(undefined, '2026-12-01')).toBeNull();
  });
});

describe('compareLearners', () => {
  const ids = (rows) => [...rows].sort(compareLearners).map((r) => r.studentId);
  it('sorts by last name, then first name, then studentId', () => {
    expect(ids([
      { studentId: '3', lastName: 'Dy', firstName: 'Ben' },
      { studentId: '2', lastName: 'Cruz', firstName: 'Ben' },
      { studentId: '1', lastName: 'Cruz', firstName: 'Ana' },
      { studentId: '0', lastName: 'Cruz', firstName: 'Ana' },
    ])).toEqual(['0', '1', '2', '3']);
  });
  it('ignores case and accents, so the first name decides between look-alike last names', () => {
    expect(ids([
      { studentId: 'a', lastName: 'Dela Cruz', firstName: 'Ana' },
      { studentId: 'b', lastName: 'dela cruz', firstName: 'Ben' },
    ])).toEqual(['a', 'b']);
    expect(ids([
      { studentId: 'a', lastName: 'Peña', firstName: 'Ana' },
      { studentId: 'b', lastName: 'Pena', firstName: 'Ben' },
    ])).toEqual(['a', 'b']);
  });
  it('treats missing names as empty', () => {
    expect(ids([{ studentId: 'b', lastName: 'Abad' }, { studentId: 'a' }])).toEqual(['a', 'b']);
  });
});
