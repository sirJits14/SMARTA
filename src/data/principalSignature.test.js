import { expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => []);
vi.mock('../firebase.js', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: (_functions, name) => async (data) => { sent.push([name, data]); return { data: { from: name } }; } }));

import { getPrincipalSignature, removePrincipalSignature, savePrincipalSignature } from './principalSignature.js';

it('names the principal on screen when reading and saving', async () => {
  await expect(getPrincipalSignature('Maria Santos')).resolves.toEqual({ from: 'getPrincipalSignatureFn' });
  await savePrincipalSignature('QUJD', 'Maria Santos');
  await removePrincipalSignature();
  expect(sent).toEqual([
    ['getPrincipalSignatureFn', { principalName: 'Maria Santos' }],
    ['savePrincipalSignatureFn', { contentBase64: 'QUJD', principalName: 'Maria Santos' }],
    ['removePrincipalSignatureFn', {}],
  ]);
});
