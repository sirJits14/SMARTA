import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PASS_FONT } from '../tempPassCard.js';

let loadPassFont;
beforeEach(async () => { vi.resetModules(); ({ loadPassFont } = await import('./index.js')); });

const setup = (load = async (face) => face) => {
  const made = [];
  class Face { constructor(family, source, options) { Object.assign(this, { family, source, ...options }); made.push(this); } load() { return load(this); } }
  return { Face, made, fonts: { add: vi.fn() } };
};

describe('loadPassFont', () => {
  it('adds the three weights under the private name, once', async () => {
    const deps = setup();
    await Promise.all([loadPassFont(deps), loadPassFont(deps)]);
    await loadPassFont(deps);
    expect(deps.made.map((f) => [f.family, f.weight])).toEqual([[PASS_FONT, '400'], [PASS_FONT, '600'], [PASS_FONT, '700']]);
    expect(deps.fonts.add).toHaveBeenCalledTimes(3);
  });
  it('fails when a file cannot be loaded, adds nothing, and can be tried again', async () => {
    const broken = setup(async (face) => { if (face.weight === '600') throw new Error('offline'); return face; });
    await expect(loadPassFont(broken)).rejects.toThrow('offline');
    expect(broken.fonts.add).not.toHaveBeenCalled();
    const working = setup();
    await loadPassFont(working);
    expect(working.fonts.add).toHaveBeenCalledTimes(3);
  });
  it('gives up after the time limit', async () => {
    await expect(loadPassFont({ ...setup(() => new Promise(() => {})), timeoutMs: 5 })).rejects.toThrow('did not load in time');
  });
});

it('keeps the license beside the font files', () => {
  expect(readFileSync(new URL('./OFL.txt', import.meta.url), 'utf8')).toContain('SIL OPEN FONT LICENSE');
});
