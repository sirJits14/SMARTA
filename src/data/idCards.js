import { collection, doc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase.js';
import { BATCH_LOG, batchLogEntry, batchOrigin } from '../../shared/idCardBatchLog.js';
import { isOfficialCardPrinted } from '../../shared/tempPass.js';

const OPS_PER_BATCH = 500; // Firestore's hard limit per writeBatch
const BATCH = 'id_card_batch';
const APPROVED = 'id_card_approved';

const printedMark = (student, me) =>
  ({ idCard: { printedAt: serverTimestamp(), printedBy: me.email, lrn: student.lrn } });

// Runs `write(batch, item)` for every item, committing before a batch would
// pass Firestore's operation limit. `opsPerItem` is how many writes each
// item adds.
async function writeInChunks(items, opsPerItem, write) {
  const size = Math.floor(OPS_PER_BATCH / opsPerItem);
  for (let i = 0; i < items.length; i += size) {
    const batch = writeBatch(db);
    items.slice(i, i + size).forEach((item) => write(batch, item));
    await batch.commit();
  }
}

// Saved batch history (spec 2026-12-06): every batch change below adds its log entry to the same
// write, so the change and its record are saved together or not at all. A BatchItem is
// { studentId, student, section, entry }: student and section are null when the learner record or
// their enrollment is missing; entry is the id_card_batch document (null for a new add).
const logTo = (batch, event, item, me, schoolYear, origin = batchOrigin(item.entry)) =>
  batch.set(doc(collection(db, BATCH_LOG)), batchLogEntry({
    event, actor: me.email, actorName: me.name, at: serverTimestamp(), schoolYear,
    studentId: item.studentId, student: item.student, section: item.section, origin, reprint: isOfficialCardPrinted(item.student),
  }));

const addTo = (batch, { student, section }, me, schoolYear, origin) => {
  batch.set(doc(db, BATCH, student.id), { addedAt: serverTimestamp(), addedBy: me.email, addedByName: me.name || '', ...origin });
  batch.delete(doc(db, APPROVED, student.id));
  logTo(batch, 'added', { studentId: student.id, student, section }, me, schoolYear, origin);
};

// Records that each learner's card was printed for their current LRN;
// isIdCardPrinted in src/lib/idCardQueue.js reads it back. A printed learner
// also leaves Recently approved; deleting a document that isn't there does nothing.
// Prints from By section and Recently approved are not part of the Saved batch history.
export const markIdCardsPrinted = (students, me) =>
  writeInChunks(students, 2, (batch, student) => {
    batch.set(doc(db, 'students', student.id), printedMark(student, me), { merge: true });
    batch.delete(doc(db, APPROVED, student.id));
  });

export const removeFromIdCardBatch = (item, me, schoolYear) =>
  writeInChunks([item], 2, (batch) => {
    batch.delete(doc(db, BATCH, item.studentId));
    logTo(batch, 'removed', item, me, schoolYear);
  });

export const clearIdCardBatch = (items, me, schoolYear) =>
  writeInChunks(items, 2, (batch, item) => {
    batch.delete(doc(db, BATCH, item.studentId));
    logTo(batch, 'cleared', item, me, schoolYear);
  });

// Marking and leaving the batch share one write, so a learner is never
// marked printed while still waiting in the batch, or the other way round.
// `reprint` is read before the mark, so it says whether a card existed before this print.
export const markBatchPrinted = (items, me, schoolYear) =>
  writeInChunks(items, 4, (batch, item) => {
    batch.set(doc(db, 'students', item.studentId), printedMark(item.student, me), { merge: true });
    batch.delete(doc(db, BATCH, item.studentId));
    batch.delete(doc(db, APPROVED, item.studentId));
    logTo(batch, 'printed', item, me, schoolYear);
  });

// Recently approved holds new learners whose add request was approved. Moving
// them to the saved batch and leaving Recently approved share one write.
// `entries` are Recently approved rows: { student, section, approval }.
export const addApprovedToBatch = (entries, me, schoolYear) =>
  writeInChunks(entries, 3, (batch, entry) => addTo(batch, entry, me, schoolYear, {
    source: 'approved', approvedBy: entry.approval?.approvedByName || '', requestedBy: entry.approval?.requestedByName || '',
  }));

export const dismissApproved = (studentIds) =>
  writeInChunks(studentIds, 1, (batch, id) => batch.delete(doc(db, APPROVED, id)));

// The saved batch stores only who was added; the card's details are read
// live from the learner's records when it prints. Adding also takes the
// learner off Recently approved, so they cannot be printed from both lists.
export const addToIdCardBatch = (entry, me, schoolYear) =>
  writeInChunks([entry], 3, (batch) => addTo(batch, entry, me, schoolYear, { source: 'search', approvedBy: '', requestedBy: '' }));
