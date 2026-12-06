import { BATCH_LOG, batchLogEntry, batchOrigin } from '../../shared/idCardBatchLog.js';

const BEFORE = Object.freeze({ source: 'before', approvedBy: '', requestedBy: '' });

// One-time (spec 2026-12-06): Saved batch history for what happened before it existed. Each learner in the
// batch now gets an 'added' entry from their batch entry, and each learner with a printed card gets a
// 'printed' entry for their latest print. Older prints and past removals were never recorded. Fixed ids and
// create() make a second run add nothing. Entries are filed under the current school year.
export async function seedBatchLog(db, { apply = false } = {}) {
  const schoolYear = (await db.doc('settings/app').get()).data()?.currentSchoolYear;
  if (!schoolYear) throw new Error('settings/app.currentSchoolYear is not set.');
  const result = { added: [], printed: [], skipped: [] };

  const sectionOf = async (studentId) => {
    const enrollment = (await db.doc(`enrollments/${studentId}_${schoolYear}`).get()).data();
    if (enrollment?.status !== 'enrolled' || !enrollment.sectionId) return null;
    const section = await db.doc(`sections/${enrollment.sectionId}`).get();
    return section.exists ? { id: section.id, ...section.data() } : null;
  };
  const write = async (kind, studentId, entry) => {
    const ref = db.collection(BATCH_LOG).doc(`seed_${kind}_${studentId}`);
    if ((await ref.get()).exists) { result.skipped.push({ studentId, kind, reason: 'Already seeded.' }); return; }
    if (apply) await ref.create(entry);
    result[kind].push(studentId);
  };

  for (const doc of (await db.collection('id_card_batch').get()).docs) {
    const entry = doc.data();
    if (!entry.addedAt) { result.skipped.push({ studentId: doc.id, kind: 'added', reason: 'No added time.' }); continue; }
    const student = (await db.doc(`students/${doc.id}`).get()).data() || null;
    await write('added', doc.id, batchLogEntry({
      event: 'added', actor: entry.addedBy || '', at: entry.addedAt, schoolYear, studentId: doc.id, student,
      section: await sectionOf(doc.id), origin: batchOrigin(entry), seeded: true,
    }));
  }

  for (const doc of (await db.collection('students').get()).docs) {
    const card = doc.data().idCard;
    if (!card?.printedAt) continue;
    await write('printed', doc.id, batchLogEntry({
      event: 'printed', actor: card.printedBy || '', at: card.printedAt, schoolYear, studentId: doc.id, student: doc.data(), lrn: card.lrn,
      section: await sectionOf(doc.id), origin: BEFORE, seeded: true,
    }));
  }
  return result;
}
