import { describe, expect, it } from 'vitest';
import { dayLabel, tapLine, statusBadge, rowLabel } from './lastTap.js';

const TODAY = '2026-12-04';

describe('dayLabel', () => {
  it('names yesterday, then the date, with the year only for another year', () => {
    expect(dayLabel('2026-12-03', TODAY)).toBe('Yesterday');
    expect(dayLabel('2026-11-30', '2026-12-01')).toBe('Yesterday');
    expect(dayLabel('2025-12-31', '2026-01-01')).toBe('Yesterday');
    expect(dayLabel('2026-12-02', TODAY)).toBe('Dec 2');
    expect(dayLabel('2025-12-02', TODAY)).toBe('Dec 2, 2025');
  });
});

describe('tapLine', () => {
  it('shows today\'s tap with its time, and marks an entrance as in school', () => {
    expect(tapLine({ kind: 'in', date: TODAY, time: '07:10' }, TODAY)).toEqual({ text: 'Entered', when: '07:10 AM', inSchool: true });
    expect(tapLine({ kind: 'out', date: TODAY, time: '16:32' }, TODAY)).toEqual({ text: 'Left', when: '04:32 PM', inSchool: false });
  });
  it('shows an earlier tap with the day at the right', () => {
    expect(tapLine({ kind: 'out', date: '2026-12-03', time: '16:32' }, TODAY)).toEqual({ text: 'Last tap: Left, 04:32 PM', when: 'Yesterday', inSchool: false });
    expect(tapLine({ kind: 'in', date: '2026-11-28', time: '07:01' }, TODAY)).toEqual({ text: 'Last tap: Entered, 07:01 AM', when: 'Nov 28', inSchool: false });
  });
  it('says so when there is no tap', () => {
    expect(tapLine(null, TODAY)).toEqual({ text: 'No tap yet', when: '', inSchool: false });
    expect(tapLine(null, TODAY, { none: 'No tap that day' }).text).toBe('No tap that day');
  });
});

describe('statusBadge', () => {
  const row = (am) => ({ studentId: 'S1', am });
  it('shows Flagged over everything else', () => {
    expect(statusBadge(row({ status: 'A', overrideActive: true }), 'am')).toEqual({ label: 'Flagged', tone: 'alert' });
  });
  it('shows Absent, Late and Excused', () => {
    expect(statusBadge(row({ status: 'A' }), 'am')).toEqual({ label: 'Absent', tone: 'alert' });
    expect(statusBadge(row({ status: 'L' }), 'am')).toEqual({ label: 'Late', tone: 'calm' });
    expect(statusBadge(row({ status: 'E' }), 'am')).toEqual({ label: 'Excused', tone: 'calm' });
  });
  it('shows nothing for Present, no scan, or a missing session', () => {
    expect(statusBadge(row({ status: 'P' }), 'am')).toBeNull();
    expect(statusBadge(row({ status: 'no_scan' }), 'am')).toBeNull();
    expect(statusBadge(row(undefined), 'pm')).toBeNull();
  });
});

describe('rowLabel', () => {
  it('reads name, in school, tap, badge and extras in order', () => {
    const line = { text: 'Entered', when: '07:10 AM', inSchool: true };
    expect(rowLabel({ name: 'Dela Cruz, Juan S.', line, inSchool: true, badge: { label: 'Late' } }))
      .toBe('Dela Cruz, Juan S., in school, Entered 07:10 AM, Late');
  });
  it('leaves out what is missing', () => {
    expect(rowLabel({ name: 'Cruz, Ana B.', line: { text: 'No tap yet', when: '' }, inSchool: false, extra: ['Grade 7 – Rizal', ''] }))
      .toBe('Cruz, Ana B., No tap yet, Grade 7 – Rizal');
  });
});
