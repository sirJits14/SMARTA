import { describe, expect, it } from 'vitest';
import { BATCH_LOG, batchLogEntry, batchLogName, batchOrigin, batchSectionLabel } from './idCardBatchLog.js';

describe('Saved batch history entries', () => {
  it('names the collection', () => {
    expect(BATCH_LOG).toBe('id_card_batch_log');
  });

  it('writes the learner name the way SIMS rosters do', () => {
    expect(batchLogName({ lastName: 'Dela Cruz', firstName: 'Juan', middleName: ' Santos ', extName: 'Jr.' })).toBe('DELA CRUZ, JUAN S. JR.');
    expect(batchLogName({ lastName: 'Cruz', firstName: 'Ana' })).toBe('CRUZ, ANA');
    expect(batchLogName(null)).toBe('');
  });

  it('labels a section like the Saved batch headings', () => {
    expect(batchSectionLabel({ id: 'a', gradeLevel: 7, name: 'Rizal' })).toBe('Grade 7 - Rizal');
    expect(batchSectionLabel({ id: 'b', gradeLevel: '11', name: 'Acacia', strand: 'STEM' })).toBe('Grade 11 - Acacia · STEM');
    expect(batchSectionLabel(null)).toBe('');
  });

  it('works out how a batch entry got there, including entries from before history', () => {
    expect(batchOrigin({ source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava' })).toEqual({ source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava' });
    expect(batchOrigin({ addedBy: 'a@b', requestId: 'Q1' })).toEqual({ source: 'qr', approvedBy: '', requestedBy: '' });
    expect(batchOrigin({ addedBy: 'a@b' })).toEqual({ source: 'before', approvedBy: '', requestedBy: '' });
    expect(batchOrigin(null)).toEqual({ source: 'before', approvedBy: '', requestedBy: '' });
  });

  it('builds an entry with exactly the logged fields', () => {
    const entry = batchLogEntry({
      event: 'added', actor: 'admin@bnhs.edu.ph', actorName: 'Sir Geths', at: 'NOW', schoolYear: '2026-2027', studentId: 's1',
      student: { id: 's1', lrn: 111, lastName: 'Cruz', firstName: 'Ana' }, section: { id: 'sec1', gradeLevel: 7, name: 'Rizal' },
      origin: { source: 'search', approvedBy: '', requestedBy: '' }, reprint: 1,
    });
    expect(entry).toEqual({
      studentId: 's1', lrn: '111', name: 'CRUZ, ANA', sectionId: 'sec1', sectionLabel: 'Grade 7 - Rizal', schoolYear: '2026-2027',
      event: 'added', actor: 'admin@bnhs.edu.ph', actorName: 'Sir Geths', at: 'NOW', source: 'search', approvedBy: '', requestedBy: '',
      reprint: true, seeded: false,
    });
  });

  it('keeps a missing learner or section as empty words, and lets the seed give the printed LRN', () => {
    const entry = batchLogEntry({ event: 'printed', actor: 'a@b', at: 'T', schoolYear: 'SY', studentId: 'gone', student: null, section: null,
      origin: { source: 'before', approvedBy: '', requestedBy: '' }, seeded: true, lrn: 'OLD' });
    expect(entry).toMatchObject({ lrn: 'OLD', name: '', sectionId: '', sectionLabel: '', actorName: '', reprint: false, seeded: true });
  });
});
