import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase.js', () => ({ db: {}, functions: {} }));
vi.mock('../../data/tempPasses.js', () => ({ declineTempPassRequest: vi.fn() }));

import { PassRequestTable, blockerText, requestTargets } from './PassRequestTable.jsx';

const h = React.createElement;
const r = (id, over = {}) => ({ id, studentId: `s${id}`, displayName: `Learner ${id}`, lrn: `10000000000${id}`, sectionName: 'Rizal', gradeLevel: 8,
  reason: 'lost', note: '', requestedByName: 'Ava Adviser', createdAt: Date.UTC(2026, 11, 4, 4), hasPhoto: true, blocker: null, ...over });
const nameOf = (x) => x.displayName.toUpperCase();
const table = (props) => renderToStaticMarkup(h(PassRequestTable, { rows: [r('1')], nameOf, ...props }));

describe('PassRequestTable', () => {
  it('shows the learner, reason, adviser with the request date, note and photo', () => {
    const html = table({ rows: [r('1', { note: 'Fell in the river' }), r('2', { hasPhoto: false, reason: 'new' })] });
    for (const header of ['Name', 'LRN', 'Section', 'Reason', 'Requested by', 'Note', 'Photo']) expect(html).toContain(`>${header}</th>`);
    expect(html).toContain('LEARNER 1');
    expect(html).toContain('Grade 8 - Rizal');
    expect(html).toContain('>Lost<');
    expect(html).toContain('>New pass<');
    expect(html).toContain('Ava Adviser');
    expect(html).toContain('Dec 4, 2026');
    expect(html).toContain('Fell in the river');
    expect(html).toContain('>Yes<');
    expect(html).toContain('>No photo<');
    expect(html).not.toContain('<input');
    expect(html).not.toContain('Decline');
  });
  it('names the tick box after what it does and holds the rows it cannot take', () => {
    const html = table({ rows: [r('1'), r('2', { blocker: 'inactive' })],
      tick: { verb: 'Approve', checked: (x) => x.id === '1', enabled: (x) => !x.blocker, onToggle() {} } });
    expect(html).toMatch(/<input[^>]*aria-label="Approve LEARNER 1"[^>]*checked=""/);
    expect(html).toMatch(/<input[^>]*aria-label="Approve LEARNER 2"[^>]*disabled=""/);
    expect(table({ tick: { verb: 'Approve', checked: () => false, enabled: () => true, onToggle() {} }, disabled: true }))
      .toMatch(/<input[^>]*disabled=""/);
  });
  it('shows the flags under the name and Decline where allowed', () => {
    const html = table({ rows: [r('1'), r('2')], flags: (x) => (x.id === '1' ? h('span', null, 'FLAG') : null),
      onDecline() {}, canDecline: (x) => x.id === '2' });
    expect(html).toMatch(/LEARNER 1<div[^>]*><span>FLAG<\/span><\/div>/);
    expect(html).toContain('aria-label="Decline the request for LEARNER 2"');
    expect(html).not.toContain('aria-label="Decline the request for LEARNER 1"');
  });
  it('shows a status column in place of the photo in history', () => {
    const html = table({ status: { label: 'Printed', tone: 'success' } });
    expect(html).toContain('>Status</th>');
    expect(html).not.toContain('>Photo</th>');
    expect(html).toContain('>Printed<');
  });
  it('explains why a request can no longer be met', () => {
    expect(blockerText({ blocker: 'official-printed' })).toBe('Official ID already issued');
    expect(blockerText({ blocker: 'something-new' })).toBe('Can no longer be met');
  });
});

describe('requestTargets', () => {
  const schoolYear = '2026-2027';
  const sections = [{ id: 'g8', gradeLevel: 8, name: 'Rizal', schoolYear }, { id: 'g11', gradeLevel: 11, name: 'Luna', strand: 'STEM', schoolYear }];
  const students = [{ id: 's1', lastName: 'Abad' }, { id: 's4', lastName: 'Diaz' }];
  const enrollments = [{ studentId: 's1', sectionId: 'g8' }, { studentId: 's4', sectionId: 'g11' }];
  it('prints each request for its learner, in the learner’s current section', () => {
    const studentsById = new Map(students.map((s) => [s.id, s]));
    const enrolled = new Map(enrollments.map((e) => [e.studentId, e]));
    const sectionsById = new Map(sections.map((s) => [s.id, s]));
    expect(requestTargets([{ id: 'r1', studentId: 's1', sectionId: 'g11' }, { id: 'r4', studentId: 's4', sectionId: 'g11' }], { studentsById, enrolled, sectionsById })).toEqual([
      { studentId: 's1', requestId: 'r1', student: students[0], section: sections[0] },
      { studentId: 's4', requestId: 'r4', student: students[1], section: sections[1] },
    ]);
  });
  it('leaves out a request whose learner or section is not loaded here', () => {
    expect(requestTargets([{ id: 'r1', studentId: 's1' }, { id: 'r2', studentId: 's2' }],
      { studentsById: new Map([['s1', students[0]]]), enrolled: new Map(), sectionsById: new Map() })).toEqual([]);
  });
});
