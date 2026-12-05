import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { setup, seed, seedBaseline, as, anon, denied, STAFF, JHS, KIOSK, GUARDIAN_A, ANON } from './helpers.js';

// QR reprint requests (spec 2026-12-04): only Functions read or write them and their locks.
let env;
beforeAll(async () => { env = await setup(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore(); await seedBaseline(env);
  await seed(env, async (db) => {
    await db.doc('users/jhs@bnhs.edu').set({ name: 'JHS', role: 'jhs_coord', gradeLevel: null, disabled: false });
    await db.doc('qr_reprint_requests/r1').set({ studentId: 'S1', sectionId: 'SEC1', schoolYear: '2026-2027', status: 'pending', open: true, requestedByUid: 'gA' });
    await db.doc('qr_reprint_locks/student_S1').set({ at: new Date() });
    await db.doc('qr_print_notices/S1_5000').set({ studentId: 'S1', adviserUid: 'gA', sectionId: 'SEC1', schoolYear: '2026-2027' });
  });
});

describe.each([['administrator', STAFF], ['coordinator', JHS], ['adviser who filed it', GUARDIAN_A], ['kiosk', KIOSK], ['anonymous sign-in', ANON], ['signed-out user', null]])(
  'QR reprint requests are closed to the %s', (_label, who) => {
    const client = () => (who ? as(env, who) : anon(env));
    it('no get, list, create, update or delete', async () => {
      const db = client();
      await denied(db.doc('qr_reprint_requests/r1').get());
      await denied(db.collection('qr_reprint_requests').get());
      await denied(db.doc('qr_reprint_requests/r1').update({ status: 'approved' }));
      await denied(db.doc('qr_reprint_requests/new').set({ studentId: 'S1', status: 'pending' }));
      await denied(db.doc('qr_reprint_requests/r1').delete());
      await denied(db.doc('qr_reprint_locks/student_S1').get());
      await denied(db.doc('qr_reprint_locks/student_S1').set({ at: new Date() }));
      await denied(db.doc('qr_print_notices/S1_5000').get());
      await denied(db.collection('qr_print_notices').get());
      await denied(db.doc('qr_print_notices/S1_6000').set({ studentId: 'S1' }));
      await denied(db.doc('qr_print_notices/S1_5000').delete());
    });
  });
