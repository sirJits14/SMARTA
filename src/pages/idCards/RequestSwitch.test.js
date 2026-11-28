import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const writes = vi.hoisted(() => ({ calls: [], fail: false }));
vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/settings.js', () => ({
  setPassRequestsEnabled: async (value) => { writes.calls.push(value); if (writes.fail) throw new Error('denied'); },
}));

import RequestSwitch, { saveSwitch } from './RequestSwitch.jsx';

const h = React.createElement;
const admin = { role: 'admin' };
const others = [{ role: 'logistic' }, { role: 'glc', gradeLevel: 8 }];
const off = { passRequestsEnabled: false };
const render = (me, settings, over = {}) => renderToStaticMarkup(h(RequestSwitch, { me, settings, loading: false, error: null, ...over }));

beforeEach(() => { writes.calls = []; writes.fail = false; });

describe('adviser request switch', () => {
  it.each([admin, ...others])('shows %o that requests are on unless switched off', (me) => {
    for (const settings of [null, {}, { passRequestsEnabled: true }]) {
      const html = render(me, settings);
      expect(html).toContain('>Adviser requests: On<');
      expect(html).not.toContain('Advisers cannot send new requests.');
    }
    const html = render(me, off);
    expect(html).toContain('>Adviser requests: Off<');
    expect(html).toContain('Advisers cannot send new requests. Waiting requests can still be printed.');
  });
  it('gives an administrator the button that changes the state', () => {
    expect(render(admin, {})).toContain('>Disable requests</button>');
    expect(render(admin, off)).toContain('>Enable requests</button>');
  });
  it.each(others)('gives %o no button', (me) => {
    expect(render(me, {})).not.toContain('<button');
    expect(render(me, off)).not.toContain('<button');
  });
  it('shows nothing until the settings are known', () => {
    expect(render(admin, null, { loading: true })).toBe('');
    expect(render(admin, null, { error: new Error('x') })).toBe('');
  });
});

describe('saveSwitch', () => {
  const states = () => { const log = []; return { log, setBusy: (v) => log.push(['busy', v]), setFailed: (v) => log.push(['failed', v]) }; };
  it('writes the opposite of the current state', async () => {
    await saveSwitch(true, states());
    await saveSwitch(false, states());
    expect(writes.calls).toEqual([false, true]);
  });
  it('holds the button while saving', async () => {
    const s = states();
    await saveSwitch(true, s);
    expect(s.log).toEqual([['busy', true], ['failed', false], ['busy', false]]);
  });
  it('reports a failed save and releases the button', async () => {
    writes.fail = true;
    const s = states();
    await saveSwitch(true, s);
    expect(s.log).toEqual([['busy', true], ['failed', false], ['failed', true], ['busy', false]]);
  });
});
