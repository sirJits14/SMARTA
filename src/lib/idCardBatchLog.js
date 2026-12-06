import { batchOrigin } from '../../shared/idCardBatchLog.js';
import { manilaDate } from '../../shared/dates.js';
import { personText, whenText } from './learnerRequests.js';

// Words for Saved batch history (spec 2026-12-06). The data lives in id_card_batch_log; this only phrases it.
const DAY = 86_400_000;
const millis = (at) => at?.toMillis?.() ?? null;
const who = (name, email) => personText(name || email) || 'staff';

export const WAITING_TEXT = 'Waiting to print';
export const SEEDED_TEXT = 'Recorded before history started';
const SOURCE_TEXT = Object.freeze({ search: 'via search', approved: 'via Recently approved', qr: 'via QR request', before: '' });
const EVENTS = Object.freeze({
  added: ['Added', 'info'], printed: ['Printed', 'success'], removed: ['Removed', 'neutral'], cleared: ['Cleared', 'neutral'], declined: ['Declined', 'warning'],
});

export const EVENT_FILTERS = Object.freeze([['all', 'All'], ...Object.entries(EVENTS).map(([k, [label]]) => [k, label])]);
export const RANGE_FILTERS = Object.freeze([['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['year', 'This school year']]);
export const eventLabel = (event) => EVENTS[event]?.[0] || event;
export const eventTone = (event) => EVENTS[event]?.[1] || 'neutral';

const originParts = ({ source, approvedBy, requestedBy }) => [
  SOURCE_TEXT[source] || '',
  approvedBy ? `approved by ${personText(approvedBy)}` : '',
  requestedBy ? `asked by ${personText(requestedBy)}` : '',
];

// The second line under a Saved batch learner. `entry` is their id_card_batch document.
export const batchRowLine = (entry) =>
  [`Added by ${who(entry?.addedByName, entry?.addedBy)}`, whenText(millis(entry?.addedAt)), ...originParts(batchOrigin(entry))]
    .filter(Boolean).join(' · ');

// The details column of one history row.
export const logDetails = (row) =>
  [...originParts(row), row.reprint ? 'Reprint' : '', row.seeded ? SEEDED_TEXT : ''].filter(Boolean).join(' · ');

// One learner's status at a glance, from their history newest first.
export function learnerSummary(rows, inBatch) {
  const latest = rows[0];
  if (latest?.event === 'printed') return `Printed by ${who(latest.actorName, latest.actor)} on ${whenText(millis(latest.at))}`;
  return inBatch ? 'In the batch — waiting to print' : 'Not printed from the batch';
}

// The earliest time a When filter shows, or null for the whole school year.
export function historyRangeStart(range, nowMs) {
  if (range === 'today') return Date.parse(`${manilaDate(new Date(nowMs))}T00:00:00+08:00`);
  if (range === '7d') return nowMs - 7 * DAY;
  if (range === '30d') return nowMs - 30 * DAY;
  return null;
}
