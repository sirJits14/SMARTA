// Adviser requests to reprint a learner's official QR card (spec 2026-12-04 Part 1). Functions,
// SIMS and the Parent App import this file so they agree on who can be requested and how notices read.
import { cleanPassText } from './tempPassRequests.js';

export const QR_REPRINT_REASONS = ['lost', 'damaged'];
export const QR_LIST_STATUSES = ['pending', 'approved', 'printed', 'declined'];
export const MAX_OPEN_QR_REPRINTS = 40;
export const QR_NOTE_MAX = 500;
export const QR_DECLINE_MAX = 300;
export const cleanQrText = cleanPassText;

// The reason a learner cannot be requested, or null. A SIMS print record is not required: cards printed
// before SIMS recorded prints, or outside it, can be reprinted too (changed 2026-12-04 at the user's request).
// `queued`: the learner is in Recently approved or the Saved batch, so a card is already on its way (spec 2026-12-05).
export function qrReprintBlocker({ student, enrollment, sectionId, schoolYear, openRequest, queued = false }) {
  if (!student || !enrollment || enrollment.status !== 'enrolled' || enrollment.sectionId !== sectionId
      || enrollment.schoolYear !== schoolYear) return 'not-in-class';
  if ((student.status ?? 'active') !== 'active') return 'inactive';
  if (!String(student.lrn ?? '').trim()) return 'no-lrn';
  if (openRequest) return 'already-requested';
  if (queued) return 'queued';
  return null;
}

export function qrReadyNotice({ name, place }) {
  const where = String(place ?? '').trim();
  return {
    title: 'QR card ready',
    body: where ? `QR card for ${name} is ready for pick-up at ${where}.` : `QR card for ${name} is ready for pick-up.`,
  };
}

export const qrDeclinedNotice = ({ name, reason }) => ({ title: 'QR reprint request declined', body: `${name}: ${reason}` });
