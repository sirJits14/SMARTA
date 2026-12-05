import S from '../strings.js';
import { MAX_OPEN_QR_REPRINTS, QR_REPRINT_REASONS } from '../../../shared/qrReprints.js';
import { formatDateLabel, manilaDate } from '../../../shared/dates.js';

const BLOCKERS = new Map([
  ['not-printed', S.qrBlockedNotPrinted], ['already-requested', S.qrBlockedRequested], ['no-lrn', S.passBlockedNoLrn],
  ['inactive', S.passBlockedInactive], ['not-in-class', S.passBlockedNotInClass], ['queued', S.qrBlockedQueued],
]);
export const qrBlockerText = (blocker) => (blocker ? BLOCKERS.get(blocker) || S.passBlockedOther : '');
export const QR_STATUS_LABEL = {
  pending: S.passRequestWaiting, approved: S.qrRequestApproved, printed: S.qrRequestDone, declined: S.passRequestDeclined,
  withdrawn: S.passRequestWithdrawn, queued: S.qrRequestQueued, done: S.qrRequestDone,
};
export const QR_REASON_LABEL = { lost: S.passRequestLost, damaged: S.passRequestDamaged };

// The line under a Sent requests row: why a queued card needs no request, when a queued card printed,
// or a real request's reason and note.
export function qrRowDetail(row) {
  if (row.kind === 'queued') return S.qrRequestQueuedNote;
  if (row.kind === 'done') return row.decidedAt ? S.qrRequestPrintedOn.replace('{date}', formatDateLabel(manilaDate(new Date(row.decidedAt)))) : '';
  return [QR_REASON_LABEL[row.reason], row.note].filter(Boolean).join(' · ');
}

// `picks`: studentId -> 'lost' | 'damaged', or '' while ticked without a reason.
export function qrItems(learners, picks) {
  return (learners || [])
    .filter(({ studentId, blocker }) => !blocker && QR_REPRINT_REASONS.includes(picks[studentId]))
    .map(({ studentId }) => ({ studentId, reason: picks[studentId] }))
    .slice(0, MAX_OPEN_QR_REPRINTS);
}

export const qrUnchosen = (learners, picks) => (learners || [])
  .filter(({ studentId, blocker }) => !blocker && Object.hasOwn(picks, studentId) && !QR_REPRINT_REASONS.includes(picks[studentId])).length;

export function pruneQrPicks(picks, learners) {
  const open = new Set(learners.filter((l) => !l.blocker).map((l) => l.studentId));
  const kept = Object.entries(picks).filter(([studentId]) => open.has(studentId));
  return kept.length === Object.keys(picks).length ? picks : Object.fromEntries(kept);
}
