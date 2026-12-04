// A class adviser makes a new parent activation slip for one learner in the Parent App (spec
// 2026-12-04 Part 2). No approval: the slip works at once and the learner's previous slip stops.
// Linked guardians stay linked; issueCodeFor counts them into the new code's slots.
import { CallableError } from '../errors.js';
import { enforceRateLimit, LIMITS } from '../callable.js';
import { audit } from '../audit.js';
import { logEvent } from '../log.js';
import { str } from '../lib/validators.js';
import { loadSchoolActor } from './schoolAccess.js';
import { issueCodeFor } from './codes.js';
import { isSectionAdviser } from '../../shared/learnerRequests.js';
import { SLIP_REASON_MAX } from '../../shared/activationSlip.js';

const fail = (code, message) => { throw new CallableError(code, message); };
const identifier = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const clock = (deps) => (deps.now || (() => new Date()))();
const FULL = 'All guardian and adviser slots are linked. Ask the registrar to revoke a link first.';

export async function reissueClassActivationCode(deps, input) {
  const { db, uid } = deps;
  if (!identifier(input?.studentId)) fail('invalid-argument', 'Choose a learner.');
  const reason = str(input.reason, { name: 'Reason', min: 1, max: SLIP_REASON_MAX });
  const { studentId } = input;
  const actor = await loadSchoolActor(deps);
  if (actor.ended) fail('failed-precondition', 'This school year has ended.');
  const { schoolYear } = actor;
  const enrollment = (await db.doc(`enrollments/${studentId}_${schoolYear}`).get()).data();
  if (enrollment?.status !== 'enrolled' || !isSectionAdviser(actor, enrollment.sectionId)) {
    fail('permission-denied', "Only this learner's class adviser can make a new activation slip.");
  }
  await enforceRateLimit(db, uid, 'adviserReissueCode', LIMITS.adviserReissueCode, clock(deps).getTime());
  const [studentSnap, sectionSnap] = await Promise.all([db.doc(`students/${studentId}`).get(), db.doc(`sections/${enrollment.sectionId}`).get()]);
  const student = studentSnap.data();
  if (!student) fail('not-found', 'Learner not found.');
  if (student.activationRestricted === true) fail('failed-precondition', 'This learner is restricted. Ask the registrar.');
  const section = sectionSnap.data();
  if (!section || section.schoolYear !== schoolYear) fail('failed-precondition', 'This section is unavailable for the current school year.');

  const r = await issueCodeFor(db, { studentId, student, section, schoolYear, by: actor.email, reason });
  if (r.skipped) fail('failed-precondition', FULL);
  await audit(db, { action: 'code.reissued', actorType: 'adviser', actorUid: actor.email, targetType: 'student', targetId: studentId,
    details: { schoolYear, reason, sectionId: enrollment.sectionId, guardianSlotsFree: r.slotsFree.guardian, adviserSlotsFree: r.slotsFree.adviser } });
  logEvent('code_reissued_by_adviser', { studentId });
  return r;
}
