// "QR Code printing is done" for learners whose card was queued in SIMS (spec 2026-12-05). SIMS marks a
// card printed and deletes its id_card_batch / id_card_approved entries in one write, so the print is
// noticed from those deletes (onIdCardBatchDeleted, onIdCardApprovedDeleted in index.js).
// qr_print_notices is closed to clients; only this file writes it.
import { FieldValue } from 'firebase-admin/firestore';
import { inboxRef } from './schoolAccess.js';
import { qrReadyNotice } from '../../shared/qrReprints.js';
import { fullName } from '../lib/format.js';

export const PRINT_NOTICES = 'qr_print_notices';
const millis = (value) => (value?.toMillis ? value.toMillis() : null);

// `entry` is the deleted queue document's data. Returns true when a notice was written. Missing data
// (no print, old LRN, not enrolled, no adviser account) writes nothing; Firestore errors throw so the
// trigger retries, and the notice id (learner + print time) keeps a retry or a second queue from
// writing twice.
export async function notePrintedFromQueue(db, studentId, entry) {
  // A batch entry from a real QR reprint request: closePrintedQrReprints already closes and notifies it.
  if (!entry || (entry.requestId && entry.addedAt)) return false;
  const queuedAt = millis(entry.addedAt) ?? millis(entry.approvedAt);
  if (queuedAt === null) return false;
  const [studentSnap, settingsSnap] = await Promise.all([db.doc(`students/${studentId}`).get(), db.doc('settings/app').get()]);
  const student = studentSnap.data();
  const printedAt = millis(student?.idCard?.printedAt);
  // Not printed, printed for an old LRN, or printed before it was queued: the entry was removed,
  // dismissed or moved to the Saved batch, not printed.
  if (printedAt === null || !student.lrn || student.idCard.lrn !== student.lrn || printedAt < queuedAt) return false;
  const settings = settingsSnap.data() || {};
  const schoolYear = settings.currentSchoolYear;
  if (!schoolYear) return false;
  const enrollment = (await db.doc(`enrollments/${studentId}_${schoolYear}`).get()).data();
  if (enrollment?.status !== 'enrolled' || !enrollment.sectionId) return false;
  const adviserUid = (await db.doc(`sections/${enrollment.sectionId}`).get()).data()?.schoolAdviserUid;
  if (!adviserUid) return false;

  const key = `${studentId}_${printedAt}`;
  const ref = db.doc(`${PRINT_NOTICES}/${key}`);
  const name = fullName(student);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    // Reads end here.
    const at = FieldValue.serverTimestamp();
    tx.set(ref, { studentId, sectionId: enrollment.sectionId, schoolYear, adviserUid, displayName: name, lrn: student.lrn,
      printedAt: student.idCard.printedAt, printedBy: student.idCard.printedBy || '', createdAt: at });
    tx.set(inboxRef(db, adviserUid, `qrPrinted:${key}`),
      { type: 'qr_card_printed', studentId, ...qrReadyNotice({ name, place: settings.passPickupPlace }), createdAt: at });
    tx.set(db.collection('audit_log').doc(), { action: 'qrPrint.noticed', actorType: 'system', actorUid: 'system',
      targetType: 'qr_print_notice', targetId: key, details: { studentId, sectionId: enrollment.sectionId }, at });
    return true;
  });
}
