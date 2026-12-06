import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { retentionCutoffs } from '../lib/retention.js';
import { logEvent, logWarn } from '../log.js';
import { audit } from '../audit.js';
import { systemInbox } from './links.js';
import { handleScanEvent } from './scanEvent.js';
import { manilaDate } from '../../shared/dates.js';
import { learnerIdentity } from '../lib/format.js';
import { refreshGuardianAudience } from './guardianAudience.js';

async function deleteMatching(db, query, batchSize = 300) {
  let n = 0;
  for (;;) {
    const snap = await query.limit(batchSize).get();
    if (snap.empty) return n;
    const b = db.batch(); snap.docs.forEach((d) => b.delete(d.ref)); await b.commit();
    n += snap.size;
    if (snap.size < batchSize) return n;
  }
}
const ms = (x) => Timestamp.fromMillis(x);

// Nightly. (1) expire links whose learner is no longer enrolled in the
// link's own school year (drop/transfer) — a school-year change alone never
// ends links; staff do that with endSchoolYear; (2) delete old
// revoked/expired links, old codes, old audit rows and Saved batch history; (3) delete dormant
// guardian accounts; (4) rebuild each visited guardian's announcement audience.
export async function expireLinks({ db, auth, now }) {
  const nowMs = now().getTime();
  const sy = (await db.doc('settings/app').get()).data()?.currentSchoolYear;
  if (!sy) {
    logWarn('retention_skipped', { job: 'expireLinks', reason: 'settings/app.currentSchoolYear is not set' });
    return { expired: 0, seeded: 0, oldRevoked: 0, oldExpired: 0, oldCodes: 0, oldAudit: 0, oldBatchLog: 0, dormant: 0 };
  }
  const cut = retentionCutoffs({ currentSchoolYear: sy, nowMs });

  let expired = 0, seeded = 0;
  const checkedLearners = new Set();
  const audienceUids = new Set();
  const active = await db.collection('guardian_links').where('status', '==', 'active').get();
  for (const l of active.docs) {
    const { studentId, guardianUid, schoolYear } = l.data();
    audienceUids.add(guardianUid);
    const e = (await db.doc(`enrollments/${studentId}_${schoolYear}`).get()).data();
    if (e && e.status === 'enrolled') {
      await db.doc(`guardians/${guardianUid}`).set({ lastActiveLinkAt: ms(nowMs) }, { merge: true });
      // Links made before activation seeded learners/{id} show "—" on the
      // guardian's Home card until the learner's first gate scan; fill the
      // name in here instead. Docs written before the sort fields existed
      // (no lastName) are refreshed the same way.
      if (!checkedLearners.has(studentId)) {
        checkedLearners.add(studentId);
        const learnerRef = db.doc(`learners/${studentId}`);
        const current = (await learnerRef.get()).data();
        if (!current?.displayName || current.lastName === undefined) {
          const [student, section] = await Promise.all([db.doc(`students/${studentId}`).get(), db.doc(`sections/${e.sectionId}`).get()]);
          if (student.exists) { await learnerRef.set(learnerIdentity(student.data(), section.data(), schoolYear), { merge: true }); seeded++; }
        }
      }
      continue;
    }
    await l.ref.set({ status: 'expired', expiredAt: FieldValue.serverTimestamp(), expiredReason: 'not-enrolled' }, { merge: true });
    await systemInbox(db, guardianUid, { title: 'Access ended', body: 'Your link to a learner has ended because the learner is no longer enrolled. Contact the registrar if this is a mistake.', studentId });
    expired++;
  }

  const oldRevoked = await deleteMatching(db, db.collection('guardian_links').where('status', '==', 'revoked').where('revokedAt', '<', ms(cut.linksBeforeMs)));
  const oldExpired = await deleteMatching(db, db.collection('guardian_links').where('status', '==', 'expired').where('expiredAt', '<', ms(cut.linksBeforeMs)));
  // Codes never expire by time any more; delete them a year after they were
  // revoked or last used. Codes still 'issued' are never deleted here.
  const oldCodes = (await deleteMatching(db, db.collection('activation_codes').where('status', '==', 'revoked').where('revokedAt', '<', ms(cut.codesBeforeMs))))
    + (await deleteMatching(db, db.collection('activation_codes').where('status', '==', 'exhausted').where('lastRedeemedAt', '<', ms(cut.codesBeforeMs))));
  const oldAudit = await deleteMatching(db, db.collection('audit_log').where('at', '<', ms(cut.auditBeforeMs)));
  // Saved batch history (spec 2026-12-06) is kept as long as the audit log.
  const oldBatchLog = await deleteMatching(db, db.collection('id_card_batch_log').where('at', '<', ms(cut.auditBeforeMs)));

  let dormant = 0;
  const dormantSnap = await db.collection('guardians').where('lastActiveLinkAt', '<', ms(cut.dormantBeforeMs)).limit(200).get();
  for (const g of dormantSnap.docs) {
    // Staff-only portal users may have no family links. Their active school
    // assignment keeps the account in use; do not erase it as a dormant family.
    const school = (await db.doc(`school_accounts/${g.id}`).get()).data();
    if (school?.assignments?.some(a => a.schoolYear === sy)) continue;
    await deleteMatching(db, db.collection(`guardians/${g.id}/devices`));
    await deleteMatching(db, db.collection(`guardians/${g.id}/inbox`));
    await g.ref.delete();
    try { await auth.deleteUser(g.id); } catch (e) { logWarn('dormant_auth_delete_failed', { uid: g.id, message: e.message }); }
    await audit(db, { action: 'guardian.deleted', actorType: 'system', actorUid: null, targetType: 'guardian', targetId: g.id, details: { reason: 'dormant' } });
    dormant++;
  }

  // Learners change sections (and so grades) within the school year; rebuild
  // every visited guardian's announcement audience. Last, so a failure or a
  // timeout here can never skip retention. A guardian deleted as dormant
  // above is skipped (refreshGuardianAudience never creates a profile).
  let audience = 0;
  for (const uid of audienceUids) {
    try { if (await refreshGuardianAudience(db, uid)) audience++; } catch (e) { logWarn('audience_refresh_failed', { uid, message: e.message }); }
  }
  const counts = { expired, seeded, oldRevoked, oldExpired, oldCodes, oldAudit, oldBatchLog, dormant, audience };
  logEvent('expire_links_done', counts);
  return counts;
}

// Nightly. Device hygiene + school-year retention for inbox, events, raw log,
// and resolved requests/reports.
export async function pruneDevices({ db, now }) {
  const nowMs = now().getTime();
  const sy = (await db.doc('settings/app').get()).data()?.currentSchoolYear;
  if (!sy) {
    logWarn('retention_skipped', { job: 'pruneDevices', reason: 'settings/app.currentSchoolYear is not set' });
    return { devices: 0, inbox: 0, events: 0, scanEvents: 0, resolved: 0 };
  }
  const cut = retentionCutoffs({ currentSchoolYear: sy, nowMs });
  const stale = await deleteMatching(db, db.collectionGroup('devices').where('refreshedAt', '<', ms(cut.devicesStaleBeforeMs)));
  const disabled = await deleteMatching(db, db.collectionGroup('devices').where('disabledAt', '<', ms(cut.devicesDisabledBeforeMs)));
  const inboxBeforeMs = Date.parse(`${cut.eventsBefore}T00:00:00+08:00`);
  const inbox = await deleteMatching(db, db.collectionGroup('inbox').where('createdAt', '<', ms(inboxBeforeMs)));
  const events = await deleteMatching(db, db.collectionGroup('events').where('scannedDate', '<', cut.eventsBefore));
  const scanEvents = await deleteMatching(db, db.collection('scan_events').where('scannedDate', '<', cut.eventsBefore));
  const resolved = (await deleteMatching(db, db.collection('reports').where('status', '==', 'resolved').where('resolvedAt', '<', ms(cut.resolvedBeforeMs))))
    + (await deleteMatching(db, db.collection('access_requests').where('status', 'in', ['approved', 'denied']).where('resolvedAt', '<', ms(cut.resolvedBeforeMs))));
  const counts = { devices: stale + disabled, inbox, events, scanEvents, resolved };
  logEvent('prune_done', counts);
  return counts;
}

// Nightly safety net for lost triggers (spec §9): any raw event from the last
// two days without a projection is re-processed with push suppressed.
export async function reconcileEvents(deps) {
  const { db, now } = deps;
  const today = manilaDate(now());
  const yesterday = manilaDate(new Date(now().getTime() - 86400_000));
  const raw = await db.collection('scan_events').where('scannedDate', 'in', [today, yesterday]).get();
  let missing = 0, failed = 0;
  for (const r of raw.docs) {
    const data = r.data();
    if (data.kind === 'void') continue;
    const projected = await db.doc(`learners/${data.studentId}/events/${r.id}`).get();
    // fanOutDone (not just the projection existing) is required: the
    // projection is written before guardian inbox fan-out runs, so a raw
    // event whose fan-out loop threw partway through would otherwise look
    // indistinguishable from a fully-delivered one here.
    if (projected.exists && projected.data().fanOutDone === true) continue;
    missing++;
    const res = await handleScanEvent(deps, { eventId: r.id, data, suppressPush: true });
    if (res.outcome !== 'processed') failed++;
  }
  logEvent('reconcile_done', { scanned: raw.size, missing, failed });
  return { scanned: raw.size, missing, failed };
}
