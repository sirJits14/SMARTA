// Saved batch history (spec 2026-12-06). One append-only entry per add, removal, clear, print or decline,
// written in the same write as the change it records. SIMS writes added/removed/cleared/printed; the
// server writes QR approvals (added, source 'qr') and declines. Shared so SIMS, functions and the seed
// script build identical entries. firestore.rules checks the same field list.
export const BATCH_LOG = 'id_card_batch_log';

export const batchSectionLabel = (section) =>
  (section ? `Grade ${section.gradeLevel} - ${section.name}${section.strand ? ` · ${section.strand}` : ''}` : '');

// The same words as SIMS's roster fullName (src/lib/roster.js): "DELA CRUZ, JUAN S. JR."
export function batchLogName(student) {
  if (!student) return '';
  const mi = student.middleName?.trim() ? ` ${student.middleName.trim()[0]}.` : '';
  const ext = student.extName?.trim() ? ` ${student.extName.trim()}` : '';
  return `${student.lastName ?? ''}, ${student.firstName ?? ''}${mi}${ext}`.toUpperCase();
}

// How a batch entry got there. Entries written before history began carry no source: a requestId means
// an approved QR request put them there; anything else is 'before'.
export const batchOrigin = (entry) => ({
  source: entry?.source || (entry?.requestId ? 'qr' : 'before'),
  approvedBy: entry?.approvedBy || '',
  requestedBy: entry?.requestedBy || '',
});

// `lrn` overrides the learner's current LRN (the seed logs the LRN a past card was printed for).
export const batchLogEntry = ({
  event, actor, actorName = '', at, schoolYear, studentId, student = null, section = null, origin, reprint = false, seeded = false, lrn,
}) => ({
  studentId,
  lrn: String(lrn ?? student?.lrn ?? ''),
  name: batchLogName(student),
  sectionId: section?.id || '',
  sectionLabel: batchSectionLabel(section),
  schoolYear,
  event,
  actor,
  actorName: actorName || '',
  at,
  source: origin.source,
  approvedBy: origin.approvedBy,
  requestedBy: origin.requestedBy,
  reprint: Boolean(reprint),
  seeded: Boolean(seeded),
});
