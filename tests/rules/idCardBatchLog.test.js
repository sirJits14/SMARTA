import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, seed, seedBaseline, as, anon, ok, denied, STAFF, JHS, KIOSK, GUARDIAN_A, ANON } from './helpers.js';

const now = () => firebase.firestore.FieldValue.serverTimestamp();
const entry = (over = {}) => ({
  studentId: 'S1', lrn: '100000000001', name: 'CRUZ, ANA', sectionId: 'SEC1', sectionLabel: 'Grade 7 - Rizal', schoolYear: '2026-2027',
  event: 'removed', actor: 'registrar@bnhs.edu', actorName: 'Registrar', at: now(), source: 'search', approvedBy: '', requestedBy: '',
  reprint: false, seeded: false, ...over,
});
const log = (db) => db.collection('id_card_batch_log');

let env;
beforeAll(async () => { env = await setup(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore(); await seedBaseline(env);
  await seed(env, async (db) => {
    await db.doc('users/jhs@bnhs.edu').set({ name: 'JHS', role: 'jhs_coord', gradeLevel: null, disabled: false });
    await db.doc('id_card_batch_log/L1').set({ ...entry(), at: new Date() });
  });
});

describe('id_card_batch_log', () => {
  it('admins read the history and log each client event under their own email at server time', async () => {
    const db = as(env, STAFF);
    await ok(log(db).get());
    for (const event of ['removed', 'cleared', 'printed']) await ok(log(db).add(entry({ event, source: 'qr' })));
    await ok(log(db).add(entry({ event: 'added', source: 'search' })));
    await ok(log(db).add(entry({ event: 'added', source: 'approved', approvedBy: 'Cleo', requestedBy: 'Ava' })));
  });

  it('refuses an entry that claims another actor, a client time, a server-only event or a seed', async () => {
    const db = as(env, STAFF);
    await denied(log(db).add(entry({ actor: 'someone@bnhs.edu' })));
    await denied(log(db).add(entry({ at: new Date() })));
    await denied(log(db).add(entry({ event: 'declined' })));
    await denied(log(db).add(entry({ event: 'added', source: 'qr' })));
    await denied(log(db).add(entry({ event: 'added', source: 'before' })));
    await denied(log(db).add(entry({ seeded: true })));
    await denied(log(db).add(entry({ event: 'edited' })));
    await denied(log(db).add(entry({ source: 'parent' })));
  });

  it('refuses extra, missing or mistyped fields', async () => {
    const db = as(env, STAFF);
    await denied(log(db).add(entry({ note: 'x' })));
    const { requestedBy, ...missing } = entry();
    await denied(log(db).add(missing));
    await denied(log(db).add(entry({ reprint: 'no' })));
    await denied(log(db).add(entry({ studentId: '' })));
    await denied(log(db).add(entry({ actorName: 7 })));
  });

  it('nobody can change or delete an entry from the app', async () => {
    const db = as(env, STAFF);
    await denied(db.doc('id_card_batch_log/L1').update({ event: 'printed' }));
    await denied(db.doc('id_card_batch_log/L1').set(entry()));
    await denied(db.doc('id_card_batch_log/L1').delete());
  });

  for (const [label, who] of [['coordinator', JHS], ['kiosk', KIOSK], ['guardian', GUARDIAN_A], ['anonymous sign-in', ANON]]) {
    it(`${label} can neither read nor write`, async () => {
      const db = as(env, who);
      await denied(db.doc('id_card_batch_log/L1').get());
      await denied(log(db).get());
      await denied(log(db).add(entry({ actor: who.token.email ?? '' })));
    });
  }

  it('signed-out users can neither read nor write', async () => {
    await denied(anon(env).doc('id_card_batch_log/L1').get());
    await denied(log(anon(env)).add(entry()));
  });
});
