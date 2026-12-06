import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EVENT_FILTERS, RANGE_FILTERS, SEEDED_TEXT, WAITING_TEXT, batchRowLine, eventLabel, eventTone, historyRangeStart, learnerSummary, logDetails,
} from './idCardBatchLog.js';
import { whenText } from './learnerRequests.js';

const at = (ms) => ({ toMillis: () => ms });
const T0 = Date.parse('2026-12-06T09:14:00+08:00');

describe('Saved batch row line', () => {
  it('says who added a searched learner and when', () => {
    expect(batchRowLine({ addedBy: 'geths@bnhs.edu.ph', addedByName: 'Sir Geths', addedAt: at(T0), source: 'search' }))
      .toBe(`Added by SIR GETHS · ${whenText(T0)} · via search`);
  });
  it('adds who approved and who asked for a QR request', () => {
    expect(batchRowLine({ addedBy: 'a@b', addedByName: 'Sir Geths', addedAt: at(T0), source: 'qr', approvedBy: 'Sir Geths', requestedBy: 'Ms. Reyes' }))
      .toBe(`Added by SIR GETHS · ${whenText(T0)} · via QR request · approved by SIR GETHS · asked by MS. REYES`);
  });
  it('falls back to the email, treats an old entry with a requestId as a QR request, and skips a pending time', () => {
    expect(batchRowLine({ addedBy: 'a@b.ph', addedAt: null, requestId: 'Q1' })).toBe('Added by a@b.ph · via QR request');
    expect(batchRowLine({ addedBy: 'a@b.ph', addedAt: at(T0) })).toBe(`Added by a@b.ph · ${whenText(T0)}`);
    expect(batchRowLine(null)).toBe('Added by staff');
  });
  it('names the waiting status', () => {
    expect(WAITING_TEXT).toBe('Waiting to print');
  });
});

describe('History words', () => {
  it('labels and colours each event', () => {
    expect(['added', 'printed', 'removed', 'cleared', 'declined'].map(eventLabel)).toEqual(['Added', 'Printed', 'Removed', 'Cleared', 'Declined']);
    expect(['added', 'printed', 'removed', 'cleared', 'declined'].map(eventTone)).toEqual(['info', 'success', 'neutral', 'neutral', 'warning']);
    expect(EVENT_FILTERS.map(([k]) => k)).toEqual(['all', 'added', 'printed', 'removed', 'cleared', 'declined']);
    expect(RANGE_FILTERS.map(([, label]) => label)).toEqual(['Today', 'Last 7 days', 'Last 30 days', 'This school year']);
  });
  it('lists how the learner got there, the reprint flag and seeded rows', () => {
    expect(logDetails({ source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava', reprint: true, seeded: false }))
      .toBe('via Recently approved · approved by CLEO · asked by AVA · Reprint');
    expect(logDetails({ source: 'before', approvedBy: '', requestedBy: '', reprint: false, seeded: true })).toBe(SEEDED_TEXT);
    expect(SEEDED_TEXT).toBe('Recorded before history started');
  });
  it('sums up one learner from their newest entry', () => {
    const printed = { event: 'printed', actor: 'a@b.ph', actorName: 'Sir Geths', at: at(T0) };
    expect(learnerSummary([printed, { event: 'added' }], false)).toBe(`Printed by SIR GETHS on ${whenText(T0)}`);
    expect(learnerSummary([{ event: 'added' }], true)).toBe('In the batch — waiting to print');
    expect(learnerSummary([{ event: 'removed' }], false)).toBe('Not printed from the batch');
    expect(learnerSummary([], false)).toBe('Not printed from the batch');
  });
});

describe('historyRangeStart', () => {
  const now = Date.parse('2026-12-05T17:30:00Z'); // 01:30 on 6 Dec in Manila
  it('starts Today at Manila midnight', () => {
    expect(historyRangeStart('today', now)).toBe(Date.parse('2026-12-06T00:00:00+08:00'));
  });
  it('counts 7 and 30 days back, and leaves the school year open', () => {
    expect(historyRangeStart('7d', now)).toBe(now - 7 * 86_400_000);
    expect(historyRangeStart('30d', now)).toBe(now - 30 * 86_400_000);
    expect(historyRangeStart('year', now)).toBeNull();
  });
});

describe('indexes', () => {
  it('has the four id_card_batch_log indexes the History view needs', () => {
    const { indexes } = JSON.parse(readFileSync(new URL('../../firestore.indexes.json', import.meta.url), 'utf8'));
    const field = (fieldPath, order = 'ASCENDING') => ({ fieldPath, order });
    for (const fields of [
      [field('schoolYear'), field('at', 'DESCENDING')],
      [field('schoolYear'), field('event'), field('at', 'DESCENDING')],
      [field('studentId'), field('at', 'DESCENDING')],
      [field('studentId'), field('event'), field('at', 'DESCENDING')],
    ]) expect(indexes).toContainEqual({ collectionGroup: 'id_card_batch_log', queryScope: 'COLLECTION', fields });
  });
});
