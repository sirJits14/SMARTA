import { beforeEach, describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { db, clearAll, seedSchool } from './helpers.js';
import { reissueClassActivationCode } from '../../src/handlers/adviserSlips.js';
import { reissueClassActivationCodeFn } from '../../index.js';
import { hashCode } from '../../src/lib/activationCode.js';

const year = '2026-2027';
const NOW = new Date('2026-12-04T08:00:00+08:00');
const school = (uid = 'adv', email = `${uid}@deped.gov.ph`) => ({ db: db(), now: () => NOW, uid, email, displayName: 'Ava Adviser', authTime: Math.floor(NOW.getTime() / 1000) });
const make = (studentId = 'S1', reason = 'Lost', uid = 'adv') => reissueClassActivationCode(school(uid), { studentId, reason });
const codeDoc = async (code) => (await db().doc(`activation_codes/${hashCode(code)}`).get()).data();

beforeEach(async () => {
  await clearAll(); await seedSchool();
  const d = db();
  // gA stays linked to S1 as a guardian; gB's seeded link is removed so one guardian slot is free.
  await d.doc('guardian_links/gB_S1').delete();
  await d.doc('sections/SEC2').set({ name: 'Mabini', gradeLevel: 7, schoolYear: year });
  await d.doc(`enrollments/S2_${year}`).set({ studentId: 'S2', sectionId: 'SEC2', schoolYear: year, status: 'enrolled' });
  await d.doc('school_accounts/adv').set({ displayName: 'Ava Adviser', assignments: [{ role: 'adviser', schoolYear: year, sectionId: 'SEC1', gradeLevel: 7 }] });
});

describe('reissueClassActivationCode', () => {
  it('is wired as a callable', () => {
    expect(typeof reissueClassActivationCodeFn).toBe('function');
  });
  it('makes a slip for a learner in the adviser\'s class at once, with no approval', async () => {
    const r = await make();
    expect(r.slip).toMatchObject({ studentId: 'S1', name: 'Cruz, Ana B.', lrn: '100000000001', sectionLabel: 'Grade 7 – Rizal', schoolYear: year });
    expect(r.slip.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(r.slotsFree).toEqual({ guardian: 1, adviser: 1 });
    expect((await codeDoc(r.slip.code)).status).toBe('issued');
  });
  it('stops the previous slip and keeps linked guardians linked', async () => {
    const first = await make();
    const second = await make('S1', 'Other: Torn');
    expect(await codeDoc(first.slip.code)).toMatchObject({ status: 'revoked', revokedReason: 'Other: Torn', revokedBy: 'adv@deped.gov.ph' });
    expect((await codeDoc(second.slip.code)).status).toBe('issued');
    expect((await db().doc('guardian_links/gA_S1').get()).data().status).toBe('active');
  });
  it('writes an adviser audit row', async () => {
    await make('S1', 'Damaged');
    const rows = (await db().collection('audit_log').where('action', '==', 'code.reissued').get()).docs.map((d) => d.data());
    expect(rows).toEqual([{ action: 'code.reissued', actorType: 'adviser', actorUid: 'adv@deped.gov.ph', targetType: 'student', targetId: 'S1',
      details: { schoolYear: year, reason: 'Damaged', sectionId: 'SEC1', guardianSlotsFree: 1, adviserSlotsFree: 1 }, at: expect.any(Timestamp) }]);
  });
  it('refuses a learner in another class', async () => {
    await expect(make('S2')).rejects.toMatchObject({ code: 'permission-denied' });
  });
  it('refuses a restricted learner', async () => {
    await db().doc('students/S1').update({ activationRestricted: true });
    await expect(make()).rejects.toMatchObject({ code: 'failed-precondition', message: 'This learner is restricted. Ask the registrar.' });
  });
  it('refuses when every slot is linked', async () => {
    await db().doc('guardian_links/gB_S1').set({ guardianUid: 'gB', studentId: 'S1', status: 'active', schoolYear: year, relationship: 'Father', slot: 'guardian' });
    await db().doc('guardian_links/tAdv_S1').set({ guardianUid: 'tAdv', studentId: 'S1', status: 'active', schoolYear: year, relationship: 'Adviser', slot: 'adviser' });
    await expect(make()).rejects.toMatchObject({ code: 'failed-precondition', message: 'All guardian and adviser slots are linked. Ask the registrar to revoke a link first.' });
  });
  it('refuses once the school year has ended', async () => {
    await db().doc(`school_years/${year}`).set({ endedAt: Timestamp.fromDate(NOW) });
    await expect(make()).rejects.toMatchObject({ code: 'failed-precondition' });
  });
  it('needs a reason', async () => {
    await expect(make('S1', '')).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(make('S1', 'x'.repeat(201))).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});
