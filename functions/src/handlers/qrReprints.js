// Adviser requests to reprint a learner's official QR card (spec 2026-12-04 Part 1). Advisers file from
// the Parent App (school calls); administrators approve them into the Saved batch (id_card_batch) or decline
// them in SIMS (admin calls); printing closes them (closePrintedQrReprints, from onStudentWritten).
// qr_reprint_requests is closed to clients; only this file writes it.
import { FieldValue } from 'firebase-admin/firestore';
import { CallableError } from '../errors.js';
import { enforceRateLimit, LIMITS } from '../callable.js';
import { loadSchoolActor, inboxRef } from './schoolAccess.js';
import { currentYear } from './advisorySlips.js';
import { isSectionAdviser } from '../../shared/learnerRequests.js';
import {
  MAX_OPEN_QR_REPRINTS, QR_DECLINE_MAX, QR_LIST_STATUSES, QR_NOTE_MAX, QR_REPRINT_REASONS, cleanQrText, qrDeclinedNotice, qrReadyNotice,
  qrReprintBlocker,
} from '../../shared/qrReprints.js';
import { fullName } from '../lib/format.js';
import { PRINT_NOTICES } from './qrPrintNotices.js';
import { BATCH_LOG, batchLogEntry, batchOrigin } from '../../shared/idCardBatchLog.js';
import { isOfficialCardPrinted } from '../../shared/tempPass.js';

const fail = (code, message) => { throw new CallableError(code, message); };
const identifier = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const millis = (value) => (value?.toMillis ? value.toMillis() : null);
const clock = (deps) => (deps.now || (() => new Date()))();
const requestsOf = (db) => db.collection('qr_reprint_requests');
const batchRef = (db, studentId) => db.doc(`id_card_batch/${studentId}`);
const approvedRef = (db, studentId) => db.doc(`id_card_approved/${studentId}`);
const auditRow = (actorUid, actorType, action, targetId, details) => ({ action, actorType, actorUid, targetType: 'qr_reprint_request',
  targetId, details, at: FieldValue.serverTimestamp() });
const audit = (db, tx, ...row) => tx.set(db.collection('audit_log').doc(), auditRow(...row));
const notify = (db, tx, request, requestId, status, notice) => tx.set(inboxRef(db, request.requestedByUid, `qrReprint:${requestId}`),
  { type: 'qr_reprint_request', requestId, status, ...notice, createdAt: FieldValue.serverTimestamp() });

// Saved batch history (spec 2026-12-06): a QR approval that adds the learner and a decline that takes them
// out are logged in the same transaction, like SIMS's own batch changes.
const actorName = (deps) => deps.profile?.name || '';
const sectionOf = (snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null);
const logBatch = (db, tx, deps, { event, schoolYear, studentId, student, section, origin }) =>
  tx.set(db.collection(BATCH_LOG).doc(), batchLogEntry({
    event, actor: deps.email, actorName: actorName(deps), at: FieldValue.serverTimestamp(), schoolYear,
    studentId, student, section, origin, reprint: isOfficialCardPrinted(student),
  }));

const FULL = `You already have ${MAX_OPEN_QR_REPRINTS} QR reprint requests open. Wait for some to be printed.`;
const ADVISER_LIST = 50;
const ADMIN_LIST = 200;
const READ_BATCH = 100;

// Server-only lock documents serialize filings, exactly as temp_pass_request_locks do (see the comment on
// lockRef in tempPassRequests.js): the open-request queries run after both lock reads, so the 40-open
// limit and one open request per learner hold under concurrent calls.
const lockRef = (db, key) => db.doc(`qr_reprint_locks/${key}`);
// Equality filters only: no composite index.
const learnerOpen = (db, studentId, schoolYear) => requestsOf(db).where('studentId', '==', studentId)
  .where('open', '==', true).where('schoolYear', '==', schoolYear).limit(1);
const adviserOpen = (db, uid, schoolYear) => requestsOf(db).where('requestedByUid', '==', uid)
  .where('open', '==', true).where('schoolYear', '==', schoolYear).select().limit(MAX_OPEN_QR_REPRINTS + 1);

function requireAdviser(actor, sectionId) {
  if (actor.ended) fail('failed-precondition', 'This school year has ended.');
  if (!isSectionAdviser(actor, sectionId)) fail('permission-denied', "Only this class's adviser can request QR reprints.");
}

async function currentSection(db, sectionId, schoolYear) {
  const snap = await db.doc(`sections/${sectionId}`).get();
  const section = snap.data();
  if (!section || section.schoolYear !== schoolYear || !Number.isInteger(section.gradeLevel) || section.gradeLevel < 7 || section.gradeLevel > 12) {
    fail('failed-precondition', 'This section is unavailable for the current school year.');
  }
  return { ...section, id: snap.id };
}

function requestItems(input) {
  const items = input?.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_OPEN_QR_REPRINTS) fail('invalid-argument', 'Choose 1–40 learners.');
  if (!items.every((i) => isPlainObject(i) && identifier(i.studentId) && QR_REPRINT_REASONS.includes(i.reason))) {
    fail('invalid-argument', 'Choose Lost or Damaged for each learner.');
  }
  if (new Set(items.map((i) => i.studentId)).size !== items.length) fail('invalid-argument', 'Choose each learner once.');
  return items.map(({ studentId, reason }) => ({ studentId, reason }));
}

async function readAll(db, refs) {
  const out = [];
  for (let i = 0; i < refs.length; i += READ_BATCH) {
    const chunk = refs.slice(i, i + READ_BATCH);
    if (chunk.length) out.push(...(await db.getAll(...chunk)).map((s) => s.data()));
  }
  return out;
}
const byName = (a, b) => (a.lastName || '').localeCompare(b.lastName || '') || (a.firstName || '').localeCompare(b.firstName || '');

export async function requestQrReprints(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.sectionId)) fail('invalid-argument', 'Choose a class.');
  const actor = await loadSchoolActor(deps);
  requireAdviser(actor, input.sectionId);
  const items = requestItems(input);
  if (input.note !== undefined && input.note !== null && typeof input.note !== 'string') fail('invalid-argument', 'Check the note and try again.');
  const note = cleanQrText(input.note, QR_NOTE_MAX);
  await enforceRateLimit(db, uid, 'qrReprintRequest', LIMITS.qrReprintRequest, clock(deps).getTime());
  const { schoolYear } = actor;
  const section = await currentSection(db, input.sectionId, schoolYear);
  if ((await adviserOpen(db, uid, schoolYear).get()).size + items.length > MAX_OPEN_QR_REPRINTS) fail('resource-exhausted', FULL);

  const created = []; const skipped = [];
  for (const { studentId, reason } of items) {
    const result = await db.runTransaction(async (tx) => {
      const adviserLock = lockRef(db, `adviser_${uid}`);
      const learnerLock = lockRef(db, `student_${studentId}`);
      await tx.get(adviserLock);
      await tx.get(learnerLock);
      const now = await loadSchoolActor(deps, tx);
      const [student, enrollment, waiting, mine, batched, approved] = await Promise.all([
        tx.get(db.doc(`students/${studentId}`)), tx.get(db.doc(`enrollments/${studentId}_${schoolYear}`)),
        learnerOpen(db, studentId, schoolYear).get(), adviserOpen(db, uid, schoolYear).get(),
        tx.get(batchRef(db, studentId)), tx.get(approvedRef(db, studentId)),
      ]);
      if (now.schoolYear !== schoolYear) fail('failed-precondition', 'The school year changed. Try again.');
      requireAdviser(now, section.id);
      const blocker = qrReprintBlocker({ student: student.data(), enrollment: enrollment.data(), sectionId: section.id, schoolYear,
        openRequest: !waiting.empty, queued: batched.exists || approved.exists });
      if (blocker) return { skip: blocker };
      if (mine.size >= MAX_OPEN_QR_REPRINTS) fail('resource-exhausted', FULL);
      // Reads end here.
      const at = FieldValue.serverTimestamp();
      tx.set(adviserLock, { at });
      tx.set(learnerLock, { at });
      const ref = requestsOf(db).doc();
      tx.set(ref, { studentId, sectionId: section.id, sectionName: section.name || '', gradeLevel: section.gradeLevel, schoolYear, reason, note,
        status: 'pending', open: true, displayName: fullName(student.data()), lrn: student.data().lrn, requestedByUid: uid,
        requestedByName: actor.displayName, requestedByEmail: actor.email, createdAt: at });
      audit(db, tx, actor.email, 'adviser', 'qrReprint.created', ref.id, { studentId, sectionId: section.id, gradeLevel: section.gradeLevel, reason });
      return { requestId: ref.id };
    });
    if (result.requestId) created.push({ requestId: result.requestId, studentId }); else skipped.push({ studentId, reason: result.skip });
  }
  return { created, skipped };
}

export async function withdrawQrReprint(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.requestId)) fail('invalid-argument', 'Choose a request.');
  const ref = requestsOf(db).doc(input.requestId);
  return db.runTransaction(async (tx) => {
    const actor = await loadSchoolActor(deps, tx);
    const request = (await tx.get(ref)).data();
    if (!request || request.requestedByUid !== uid) fail('not-found', 'Request not found.');
    if (request.status !== 'pending') fail('failed-precondition', 'This request was already handled.');
    tx.update(ref, { status: 'withdrawn', open: false, decidedAt: FieldValue.serverTimestamp() });
    audit(db, tx, actor.email, 'adviser', 'qrReprint.withdrawn', ref.id, { studentId: request.studentId, sectionId: request.sectionId });
    return { ok: true };
  });
}

const newestFirst = (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0);

export async function getQrReprintRequests(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.sectionId)) fail('invalid-argument', 'Choose a class.');
  const actor = await loadSchoolActor(deps);
  requireAdviser(actor, input.sectionId);
  const { schoolYear } = actor;
  const [enrolled, mine, printedNotices] = await Promise.all([
    db.collection('enrollments').where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).where('status', '==', 'enrolled').get(),
    requestsOf(db).where('requestedByUid', '==', uid).where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).get(),
    // Equality filters only: no composite index.
    db.collection(PRINT_NOTICES).where('adviserUid', '==', uid).where('sectionId', '==', input.sectionId).where('schoolYear', '==', schoolYear).get(),
  ]);
  const rows = enrolled.docs.map((d) => d.data()).filter((e) => identifier(e.studentId));
  const ids = rows.map((e) => e.studentId);
  const [students, open, batched, approved] = await Promise.all([
    readAll(db, ids.map((id) => db.doc(`students/${id}`))),
    Promise.all(ids.map((id) => learnerOpen(db, id, schoolYear).get())),
    readAll(db, ids.map((id) => batchRef(db, id))),
    readAll(db, ids.map((id) => approvedRef(db, id))),
  ]);
  const inClass = rows.map((enrollment, i) => ({ studentId: ids[i], student: students[i], enrollment, openRequest: !open[i].empty,
    queue: batched[i] || approved[i] || null }))
    .filter((l) => l.student)
    .sort((a, b) => byName(a.student, b.student));
  const learners = inClass.map(({ studentId, student, enrollment, openRequest, queue }) => ({
    studentId, displayName: fullName(student),
    blocker: qrReprintBlocker({ student, enrollment, sectionId: input.sectionId, schoolYear, openRequest, queued: Boolean(queue) }),
  }));

  const blank = { reason: '', note: '', declineReason: '' };
  const requestRows = mine.docs.map((d) => {
    const r = d.data();
    return { id: d.id, kind: 'request', studentId: r.studentId || '', displayName: r.displayName || '', reason: r.reason || '', note: r.note || '',
      status: r.status, declineReason: r.status === 'declined' ? r.declineReason || '' : '', createdAt: millis(r.createdAt), decidedAt: millis(r.decidedAt),
      open: r.open === true };
  });
  // A card queued in SIMS shows as waiting, unless a real open request already stands for it (spec 2026-12-05).
  const queuedRows = inClass.filter((l) => l.queue && !l.openRequest).map(({ studentId, student, queue }) => ({
    id: `queued_${studentId}`, kind: 'queued', studentId, displayName: fullName(student), ...blank, status: 'queued',
    createdAt: millis(queue.addedAt) ?? millis(queue.approvedAt), decidedAt: null }));
  const doneRows = printedNotices.docs.map((d) => {
    const n = d.data();
    const at = millis(n.printedAt);
    return { id: d.id, kind: 'done', studentId: n.studentId || '', displayName: n.displayName || '', ...blank, status: 'done', createdAt: at, decidedAt: at };
  });
  // Open requests and queued rows always show, so they can be followed (and withdrawn while pending); the
  // newest closed requests and done rows fill the list up to ADVISER_LIST rows.
  const always = [...requestRows.filter((r) => r.open), ...queuedRows];
  const history = [...requestRows.filter((r) => !r.open), ...doneRows].sort(newestFirst).slice(0, Math.max(0, ADVISER_LIST - always.length));
  const requests = [...always, ...history].sort(newestFirst).map(({ open: _open, ...row }) => row);
  return { learners, requests };
}

// ---- Administrators (adminCall): approve into the Saved batch or decline. ----

const requestId = (input) => {
  if (!identifier(input?.requestId)) fail('invalid-argument', 'Choose a request.');
  return input.requestId;
};

export async function listQrReprintRequests(deps, input) {
  const { db } = deps;
  const status = input?.status ?? 'pending';
  if (!QR_LIST_STATUSES.includes(status)) fail('invalid-argument', 'Choose waiting, approved, printed or declined requests.');
  const { schoolYear } = await currentYear(db);
  const open = status === 'pending' || status === 'approved';
  // Composite indexes: (status, schoolYear, createdAt) both directions.
  const snap = await requestsOf(db).where('status', '==', status).where('schoolYear', '==', schoolYear)
    .orderBy('createdAt', open ? 'asc' : 'desc').limit(ADMIN_LIST + 1).get();
  const truncated = snap.size > ADMIN_LIST;
  const docs = snap.docs.slice(0, ADMIN_LIST);
  const ids = [...new Set(docs.map((d) => d.data().studentId).filter(identifier))];
  const [students, enrollments, batch] = await Promise.all([
    readAll(db, ids.map((id) => db.doc(`students/${id}`))),
    open ? readAll(db, ids.map((id) => db.doc(`enrollments/${id}_${schoolYear}`))) : [],
    open ? readAll(db, ids.map((id) => batchRef(db, id))) : [],
  ]);
  const at = (list) => new Map(ids.map((id, i) => [id, list[i]]));
  const [studentOf, enrollmentOf, batchOf] = [at(students), at(enrollments), at(batch)];
  const requests = docs.map((d) => {
    const r = d.data();
    const student = studentOf.get(r.studentId);
    return {
      id: d.id, studentId: r.studentId || '', displayName: r.displayName || '', lrn: student?.lrn || r.lrn || '', sectionId: r.sectionId || '',
      sectionName: r.sectionName || '', gradeLevel: r.gradeLevel, reason: r.reason || '', note: r.note || '', requestedByName: r.requestedByName || '',
      createdAt: millis(r.createdAt), status: r.status, declineReason: r.status === 'declined' ? r.declineReason || '' : '',
      // An open request that can no longer be met: SIMS suggests declining it.
      blocker: open ? qrReprintBlocker({ student, enrollment: enrollmentOf.get(r.studentId), sectionId: r.sectionId, schoolYear, openRequest: false }) : null,
      inBatch: open && Boolean(batchOf.get(r.studentId)),
    };
  });
  return { requests, truncated };
}

export async function approveQrReprint(deps, input) {
  const { db, email } = deps;
  const id = requestId(input);
  const { schoolYear, ended } = await currentYear(db);
  if (ended) fail('failed-precondition', `The ${schoolYear} school year has ended.`);
  const ref = requestsOf(db).doc(id);
  return db.runTransaction(async (tx) => {
    const request = (await tx.get(ref)).data();
    if (!request || request.schoolYear !== schoolYear || !identifier(request.studentId)) fail('not-found', 'Request not found.');
    if (request.status !== 'pending' && request.status !== 'approved') fail('failed-precondition', 'This request was already handled.');
    const [student, enrollment, entry, sectionSnap] = await Promise.all([
      tx.get(db.doc(`students/${request.studentId}`)), tx.get(db.doc(`enrollments/${request.studentId}_${schoolYear}`)), tx.get(batchRef(db, request.studentId)),
      tx.get(db.doc(`sections/${request.sectionId}`)),
    ]);
    if (request.status === 'approved' && entry.exists) fail('failed-precondition', 'This learner is already in the Saved batch.');
    if (qrReprintBlocker({ student: student.data(), enrollment: enrollment.data(), sectionId: request.sectionId, schoolYear, openRequest: false })) {
      fail('failed-precondition', 'This request can no longer be met. Decline it instead.');
    }
    // Reads end here.
    const at = FieldValue.serverTimestamp();
    if (request.status === 'pending') tx.update(ref, { status: 'approved', approvedBy: email, approvedAt: at });
    // An entry the admin added by hand (no requestId) stays theirs: a later decline must not delete it.
    if (!(entry.exists && !entry.data()?.requestId)) {
      const origin = { source: 'qr', approvedBy: actorName(deps) || email, requestedBy: request.requestedByName || '' };
      tx.set(batchRef(db, request.studentId), { addedAt: at, addedBy: email, addedByName: actorName(deps), requestId: id, ...origin });
      logBatch(db, tx, deps, { event: 'added', schoolYear, studentId: request.studentId, student: student.data() || null, section: sectionOf(sectionSnap), origin });
    }
    audit(db, tx, email, 'staff', request.status === 'pending' ? 'qrReprint.approved' : 'qrReprint.readded', id,
      { studentId: request.studentId, sectionId: request.sectionId, gradeLevel: request.gradeLevel });
    return { ok: true };
  });
}

export async function declineQrReprint(deps, input) {
  const { db, email } = deps;
  const id = requestId(input);
  const reason = typeof input.reason === 'string' ? cleanQrText(input.reason, QR_DECLINE_MAX) : '';
  if (!reason) fail('invalid-argument', `Tell the adviser why. Enter a reason of 1–${QR_DECLINE_MAX} characters.`);
  const ref = requestsOf(db).doc(id);
  return db.runTransaction(async (tx) => {
    const request = (await tx.get(ref)).data();
    if (!request || !identifier(request.studentId)) fail('not-found', 'Request not found.');
    if (request.status !== 'pending' && request.status !== 'approved') fail('failed-precondition', 'This request was already handled.');
    const [entrySnap, student, sectionSnap] = await Promise.all([
      tx.get(batchRef(db, request.studentId)), tx.get(db.doc(`students/${request.studentId}`)), tx.get(db.doc(`sections/${request.sectionId}`)),
    ]);
    const entry = entrySnap.data();
    // Reads end here.
    tx.update(ref, { status: 'declined', open: false, declineReason: reason, decidedBy: email, decidedAt: FieldValue.serverTimestamp() });
    if (entry?.requestId === id) {
      tx.delete(batchRef(db, request.studentId));
      logBatch(db, tx, deps, { event: 'declined', schoolYear: request.schoolYear, studentId: request.studentId, student: student.data() || null,
        section: sectionOf(sectionSnap), origin: batchOrigin(entry) });
    }
    notify(db, tx, request, id, 'declined', qrDeclinedNotice({ name: request.displayName || '', reason }));
    audit(db, tx, email, 'staff', 'qrReprint.declined', id, { studentId: request.studentId, sectionId: request.sectionId, gradeLevel: request.gradeLevel });
    return { ok: true };
  });
}

// ---- Printing (onStudentWritten): SIMS writes students/{id}.idCard.printedAt when a card prints, from the
// Saved batch or By section. A new print for the current LRN closes the learner's approved requests. ----

const printedMillis = (student) => millis(student?.idCard?.printedAt);

export async function closePrintedQrReprints(db, studentId, before, after) {
  const printed = printedMillis(after);
  if (printed === null || printed === printedMillis(before) || after.idCard.lrn !== after.lrn) return 0;
  const approved = await requestsOf(db).where('studentId', '==', studentId).where('status', '==', 'approved').get();
  let closed = 0;
  for (const doc of approved.docs) {
    const done = await db.runTransaction(async (tx) => {
      const [request, settings] = await Promise.all([tx.get(doc.ref), tx.get(db.doc('settings/app'))]);
      const r = request.data();
      // A retried trigger finds it printed already and sends nothing twice.
      if (r?.status !== 'approved') return false;
      tx.update(doc.ref, { status: 'printed', open: false, printedBy: after.idCard.printedBy || '', decidedAt: FieldValue.serverTimestamp() });
      notify(db, tx, r, doc.id, 'printed', qrReadyNotice({ name: r.displayName || '', place: settings.data()?.passPickupPlace }));
      audit(db, tx, 'system', 'system', 'qrReprint.printed', doc.id, { studentId, sectionId: r.sectionId, gradeLevel: r.gradeLevel });
      return true;
    });
    if (done) closed += 1;
  }
  return closed;
}
