import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import ClassTab, { ClassRow } from './ClassTab.jsx';

// Smoke test: ClassTab pulls in Firebase, so stub it and check the module still loads and exports a screen.
vi.mock('../../firebase.js', () => ({
  app: {},
  db: {},
  auth: { currentUser: null },
  callable: () => async () => ({ data: {} }),
}));

describe('ClassTab', () => {
  it('loads and exports a component', async () => {
    const mod = await import('./ClassTab.jsx');
    expect(typeof mod.default).toBe('function');
  });
});

// A server render runs no effects, so no roster is fetched and nothing touches the network:
// it shows the first paint, where the Download SF2 button is decided by `ended` alone.
describe('ClassTab Download SF2 button', () => {
  const section = { id: 'sec-1', name: 'Rizal', gradeLevel: 7, schoolYear: '2026-2027' };
  const render = (props) => renderToStaticMarkup(createElement(ClassTab, { sections: [section], ended: false, navigate() {}, ...props }));

  it('is offered while the school year is running', () => {
    const html = render({ ended: false });
    expect(html).toContain(S.sf2Button);
    expect(html).toContain(`aria-label="${S.classActions}"`);
  });

  it('is hidden once the school year has ended', () => {
    const html = render({ ended: true });
    expect(html).not.toContain(S.sf2Button);
  });

  it('is not offered when there is no class, and the screen still renders', () => {
    const html = render({ sections: [] });
    expect(html).not.toContain(S.sf2Button);
  });
});

// The request button waits for this class's list, so it can never act for a class that is not on screen.
describe('ClassTab temporary pass button', () => {
  const section = { id: 'sec-1', name: 'Rizal', gradeLevel: 7, schoolYear: '2026-2027' };
  it('is not offered before the class list has arrived', () => {
    expect(renderToStaticMarkup(createElement(ClassTab, { sections: [section], ended: false, navigate() {} }))).not.toContain('Request temporary pass');
  });
});

// Same first-paint render: the Add learner button follows `ended` the same way.
describe('ClassTab Add learner button', () => {
  const section = { id: 'sec-1', name: 'Rizal', gradeLevel: 7, schoolYear: '2026-2027' };
  const render = (props) => renderToStaticMarkup(createElement(ClassTab, { sections: [section], ended: false, navigate() {}, ...props }));

  it('is offered while the school year is running', () => {
    expect(render({ ended: false })).toContain(S.addLearnerButton);
  });

  it('is hidden once the school year has ended', () => {
    expect(render({ ended: true })).not.toContain(S.addLearnerButton);
  });
});

describe('ClassRow', () => {
  const TODAY = '2026-12-04';
  const base = { studentId: 'S1', displayName: 'Ana B. Cruz', formalName: 'Cruz, Ana B.', lastName: 'Cruz', firstName: 'Ana', gate: { timeIn: '07:10' }, am: { status: 'L' }, pm: {}, lastTap: { kind: 'in', date: TODAY, time: '07:10' } };
  const render = (row, props = {}) => renderToStaticMarkup(createElement('ul', null, createElement(ClassRow, {
    row: { ...base, ...row }, session: 'am', date: TODAY, todayDate: TODAY, selecting: false, checked: false, onPick() {}, onOpen() {}, ...props,
  })));

  it('shows the formal name, today\'s tap, the dot, the badge and Flag', () => {
    const html = render({});
    expect(html).toContain('>Cruz, Ana B.<');
    expect(html).toContain('learner-row-dot');
    expect(html).toContain('>07:10 AM<');
    expect(html).toContain('>Entered<');
    expect(html).toContain('>Late<');
    expect(html).toContain('aria-label="Cruz, Ana B., in school, Entered 07:10 AM, Late"');
    expect(html).toContain(`>${S.classFlagAction}<`);
  });
  it('shows the previous tap and Absent for a learner who did not come', () => {
    const html = render({ gate: {}, am: { status: 'A' }, lastTap: { kind: 'out', date: '2026-12-03', time: '16:32' } });
    expect(html).toContain('>Last tap: Left, 04:32 PM<');
    expect(html).toContain('>Yesterday<');
    expect(html).toContain('class-chip class-chip--alert');
    expect(html).toContain('>Absent<');
    expect(html).not.toContain('learner-row-dot');
    expect(html).not.toContain(`>${S.classFlagAction}<`);
  });
  it('shows Flagged and Restore for a flagged learner, without the flag reason', () => {
    const html = render({ am: { status: 'A', overrideActive: true, reason: 'Not in class: clinic', actorName: 'T. Reyes' } });
    expect(html).toContain('>Flagged<');
    expect(html).toContain(`>${S.classRestoreAction}<`);
    expect(html).not.toContain('clinic');
    expect(html).not.toContain('T. Reyes');
  });
  it('says No tap yet for a learner who never tapped', () => {
    expect(render({ gate: {}, am: {}, lastTap: null })).toContain('>No tap yet<');
  });
  it('uses the gate times on a past day, without the dot', () => {
    const past = { date: '2026-12-01' };
    const left = render({ lastTap: undefined, gate: { timeIn: '07:10', timeOut: '16:00' }, am: { status: 'P' } }, past);
    expect(left).toContain('>Left<');
    expect(left).toContain('>04:00 PM<');
    const entered = render({ lastTap: undefined, gate: { timeIn: '07:10' }, am: { status: 'P' } }, past);
    expect(entered).toContain('>Entered<');
    expect(entered).not.toContain('learner-row-dot');
    expect(render({ lastTap: undefined, gate: {}, am: {} }, past)).toContain('>No tap that day<');
  });
  it('while selecting, ticks learners who can be flagged and dims the rest', () => {
    const pickable = render({}, { selecting: true, checked: true });
    expect(pickable).toContain('aria-pressed="true"');
    expect(pickable).toContain('class-check class-check--on');
    const dimmed = render({ gate: {}, am: { status: 'A' } }, { selecting: true });
    expect(dimmed).toContain('class-row--dim');
    expect(dimmed).not.toContain('<button');
  });
  it('offers no Flag or Restore when the adviser cannot correct', () => {
    const html = render({}, { onPick: null });
    expect(html).not.toContain(`>${S.classFlagAction}<`);
  });
  it('keeps the removal chip', () => {
    expect(render({}, { removalPending: true })).toContain(`>${S.removePending}<`);
  });
});
