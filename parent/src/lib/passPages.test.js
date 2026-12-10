import { describe, expect, it, vi } from 'vitest';
import S from '../strings.js';

vi.mock('../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

import { makePassPages, passPdfName, releasePages } from './passPages.js';

const requests = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, displayName: `Learner ${i}` }));
const passFor = (id, over = {}) => ({ requestId: id, studentId: `s${id}`, name: 'CRUZ, ANA', sectionLine: 'GRADE 7 – RIZAL', lrn: '1', code: `CODE-${id}`, hasPhoto: true, ...over });
function setup(answer, over = {}) {
  const pages = [];
  const deps = {
    open: vi.fn(async ({ requestIds }) => ({ passes: requestIds.map((id) => passFor(id)), skipped: [], principalName: 'P', principalTitle: 'T', ...answer })),
    photo: vi.fn(async (studentId) => `data:${studentId}`),
    load: vi.fn(async (src) => ({ src })),
    qr: vi.fn(async (code) => ({ code })),
    font: vi.fn(async () => {}),
    render: vi.fn(async (cards) => { pages.push(cards); return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }); }),
    url: () => `blob:${pages.length}`,
    ...over,
  };
  return { deps, pages };
}
const make = (n, deps) => makePassPages({ sectionId: 'SEC1', classLabel: 'Grade 7 · Rizal', requests: requests(n) }, deps);

describe('makePassPages', () => {
  it.each([[1, [1]], [4, [4]], [5, [4, 1]], [8, [4, 4]]])('puts %i passes on pages of %j', async (n, sizes) => {
    const { deps, pages } = setup();
    const result = await make(n, deps);
    expect(pages.map((cards) => cards.length)).toEqual(sizes);
    expect(result.pages).toHaveLength(sizes.length);
    expect(result.leftOut).toEqual([]);
    expect(result.pdf.type).toBe('application/pdf');
  });
  it('asks once for the chosen passes and draws each with its own code, photo and the principal', async () => {
    const { deps, pages } = setup();
    await make(2, deps);
    expect(deps.open).toHaveBeenCalledTimes(1);
    expect(deps.open).toHaveBeenCalledWith({ sectionId: 'SEC1', requestIds: ['r0', 'r1'] });
    expect(pages[0][1].images).toMatchObject({ photo: { src: 'data:sr1' }, qr: { code: 'CODE-r1' } });
    expect(pages[0][1].pass).toMatchObject({ studentId: 'sr1', principalName: 'P', principalTitle: 'T', hasPhoto: true });
  });
  it('asks for no photo when there is none on record', async () => {
    const { deps, pages } = setup({ passes: [passFor('r0', { hasPhoto: false })] });
    await make(1, deps);
    expect(deps.photo).not.toHaveBeenCalled();
    expect(pages[0][0].images.photo).toBeNull();
  });
  it.each([
    ['is refused', async () => { throw new Error('x'); }, undefined],
    ['comes back empty', async () => '', undefined],
    ['cannot be shown', undefined, async (src) => { if (src === 'data:sr0') throw new Error('x'); return { src }; }],
  ])('leaves out and names a learner whose photo %s, and continues with the rest', async (_, photo, load) => {
    const base = setup();
    const deps = { ...base.deps, ...(photo && { photo: async (id) => (id === 'sr0' ? photo(id) : `data:${id}`) }), ...(load && { load }) };
    const result = await make(2, deps);
    expect(result.leftOut).toEqual([{ requestId: 'r0', name: 'Learner 0', text: S.passLeftPhoto }]);
    expect(base.pages.map((cards) => cards.map((c) => c.pass.requestId))).toEqual([['r1']]);
  });
  it('names the learners the server skipped and makes no file when none is left', async () => {
    const { deps } = setup({ passes: [], skipped: [{ requestId: 'r0', studentId: 's', reason: 'official-printed' }, { requestId: 'r1', studentId: 's', reason: 'replaced' }] });
    expect(await make(2, deps)).toEqual({ pages: [], pdf: null, leftOut: [
      { requestId: 'r0', name: 'Learner 0', text: S.passBlockedOfficial }, { requestId: 'r1', name: 'Learner 1', text: S.passLeftEnded }] });
  });
  it('fails as a whole when the passes cannot be fetched or a page cannot be drawn', async () => {
    await expect(make(1, setup({}, { open: async () => { throw new Error('down'); } }).deps)).rejects.toThrow('down');
    await expect(make(1, setup({}, { render: async () => { throw new Error('canvas'); } }).deps)).rejects.toThrow('canvas');
  });
  it('draws the signature that came with the passes on every card, loaded once', async () => {
    const { deps, pages } = setup({ signature: 'SIG' });
    await make(2, deps);
    expect(pages[0]).toHaveLength(2);
    for (const card of pages[0]) {
      expect(card.pass.hasSignature).toBe(true);
      expect(card.images.signature).toEqual({ src: 'data:image/png;base64,SIG' });
    }
    expect(deps.load.mock.calls.filter(([src]) => src === 'data:image/png;base64,SIG')).toHaveLength(1);
  });
  it.each([['no signature', null], ['an older backend', undefined]])('leaves the space to sign with %s', async (_, signature) => {
    const { deps, pages } = setup({ signature });
    await make(1, deps);
    expect(pages[0][0].pass.hasSignature).toBe(false);
    expect(pages[0][0].images.signature).toBeNull();
  });
  it('makes nothing when the signature cannot be shown', async () => {
    const { deps, pages } = setup({ signature: 'SIG' }, { load: async (src) => { if (src.endsWith('SIG')) throw new Error('bad'); return { src }; } });
    await expect(make(1, deps)).rejects.toThrow('bad');
    expect(pages).toEqual([]);
  });
  it('does not open the passes until the font is ready', async () => {
    const { deps } = setup({}, { font: async () => { throw new Error('font'); } });
    await expect(make(1, deps)).rejects.toThrow('font');
    expect(deps.open).not.toHaveBeenCalled();
  });
  it('stops quietly once it is no longer wanted', async () => {
    const { deps, pages } = setup({}, { isCurrent: () => false });
    expect(await make(2, deps)).toBeUndefined();
    expect(pages).toEqual([]);
  });
});

it('names the file by class and date, never by learner', () => {
  expect(passPdfName('Grade 11 · Rizal (STEM)', new Date('2026-12-10T20:00:00Z'))).toBe('temporary-passes-grade-11-rizal-stem-2026-12-11.pdf');
  expect(passPdfName('', new Date('2026-12-10T00:00:00Z'))).toBe('temporary-passes-2026-12-10.pdf');
});

it('releases every page address', () => {
  const revoke = vi.fn();
  releasePages([{ url: 'a' }, { url: 'b' }], revoke);
  releasePages(undefined, revoke);
  expect(revoke.mock.calls).toEqual([['a'], ['b']]);
});
