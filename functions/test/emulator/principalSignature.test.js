import { beforeEach, describe, expect, it } from 'vitest';
import { db, auth, clearAll, clearAllAuthUsers } from './helpers.js';
import { savePrincipalSignatureFn, removePrincipalSignatureFn, getPrincipalSignatureFn } from '../../index.js';

// Made up: a 1 × 1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const NAME = 'Maria Santos';
const staff = {
  admin: { role: 'admin' }, glc7: { role: 'glc', gradeLevel: 7 }, logistic: { role: 'logistic' }, jhs: { role: 'jhs_coord' },
};
const stored = async () => (await db().doc('settings/principal_signature').get()).data();
const audits = async () => (await db().collection('audit_log').where('targetId', '==', 'principal_signature').get()).docs.map((d) => d.data());
const as = (who, data = {}) => ({ app: { appId: 'local-test' }, auth: { uid: who, token: {
  email: `${who}@x.test`, email_verified: true, auth_time: Math.floor(Date.now() / 1000) + 5, firebase: { sign_in_provider: 'password' },
} }, data });
const save = (who = 'admin', over = {}) => savePrincipalSignatureFn.run(as(who, { contentBase64: PNG, principalName: NAME, ...over }));
const remove = (who = 'admin') => removePrincipalSignatureFn.run(as(who));
const get = (who = 'admin', principalName = NAME) => getPrincipalSignatureFn.run(as(who, { principalName }));

beforeEach(async () => {
  await clearAll(); await clearAllAuthUsers();
  await db().doc('settings/app').set({ principalName: NAME, principalTitle: 'Principal IV' });
  for (const [who, profile] of Object.entries(staff)) {
    await db().doc(`users/${who}@x.test`).set({ uid: who, ...profile });
    await auth().createUser({ uid: who, email: `${who}@x.test`, password: 'local-test-password' });
  }
  await auth().createUser({ uid: 'parent', email: 'parent@x.test', emailVerified: true, password: 'local-test-password' });
});

describe('saving', () => {
  it('stores the picture with the principal it belongs to, and audits without it', async () => {
    await expect(save()).resolves.toEqual({ ok: true });
    expect(await stored()).toMatchObject({ png: PNG, principalName: NAME, updatedBy: 'admin@x.test', updatedAt: expect.anything() });
    const rows = await audits();
    expect(rows).toEqual([expect.objectContaining({ action: 'principalSignature.saved', actorUid: 'admin@x.test', targetType: 'settings', details: {} })]);
    expect(JSON.stringify(rows)).not.toContain(PNG);
  });
  it.each(['glc7', 'logistic', 'jhs', 'parent'])('is refused for %s, as is removing', async (who) => {
    await expect(save(who)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(remove(who)).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await stored()).toBeUndefined();
  });
  it.each([['nothing', undefined], ['text', 'not base64!'], ['another kind of file', Buffer.from('a'.repeat(60)).toString('base64')],
    ['too much', 'A'.repeat(150 * 1024)]])('refuses %s', async (_, contentBase64) => {
    await expect(save('admin', { contentBase64 })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(await stored()).toBeUndefined();
  });
  it('needs a saved principal, the same one the administrator saw', async () => {
    await expect(save('admin', { principalName: 'Jose Reyes' })).rejects.toMatchObject({ code: 'failed-precondition' });
    await db().doc('settings/app').update({ principalName: ' ' });
    await expect(save('admin', { principalName: ' ' })).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(await stored()).toBeUndefined();
  });
});

describe('reading', () => {
  it.each(['admin', 'glc7', 'logistic'])('is for staff who print passes (%s)', async (who) => {
    expect(await get(who)).toEqual({ status: 'none', contentBase64: null });
    await save();
    expect(await get(who)).toEqual({ status: 'ready', contentBase64: PNG });
  });
  it.each(['jhs', 'parent'])('is refused for %s', async (who) => {
    await save();
    await expect(get(who)).rejects.toMatchObject({ code: 'permission-denied' });
  });
  it('gives no picture once the principal changes, and gives it again if the name returns', async () => {
    await save();
    await db().doc('settings/app').update({ principalName: 'Jose Reyes' });
    expect(await get('logistic', 'Jose Reyes')).toEqual({ status: 'name-changed', contentBase64: null });
    await db().doc('settings/app').update({ principalName: ' MARIA  SANTOS' });
    expect(await get('logistic', NAME)).toEqual({ status: 'ready', contentBase64: PNG });
  });
  it('refuses a screen that still shows an earlier principal', async () => {
    await save();
    await expect(get('logistic', 'Jose Reyes')).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});

it('removes it once, and says so when there was none', async () => {
  await save();
  expect(await remove()).toEqual({ removed: 1 });
  expect(await remove()).toEqual({ removed: 0 });
  expect(await stored()).toBeUndefined();
  expect((await audits()).map((r) => r.action).sort()).toEqual(['principalSignature.removed', 'principalSignature.saved']);
});
