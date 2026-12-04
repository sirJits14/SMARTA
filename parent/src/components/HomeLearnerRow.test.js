import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../strings.js';
import HomeLearnerRow from './HomeLearnerRow.jsx';

vi.mock('../firebase.js', () => ({ auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

const TODAY = '2026-12-04';
const link = { id: 'L1', studentId: 'S1', learnerName: 'Ana B. Cruz' };
const learner = (over = {}) => ({ displayName: 'Ana B. Cruz', formalName: 'CRUZ, ANA B.', sectionLabel: 'Grade 7 – Rizal', ...over });
const render = (props) => renderToStaticMarkup(createElement('ul', null, createElement(HomeLearnerRow, { link, data: learner(), navigate() {}, todayDate: TODAY, ...props })));

describe('HomeLearnerRow', () => {
  it('shows the formal name, today\'s entrance with its time, the section and the blue dot', () => {
    const html = render({ data: learner({ today: { date: TODAY, events: [{ kind: 'in', time: '07:10' }] } }) });
    expect(html).toContain('>Cruz, Ana B.<');
    expect(html).toContain('learner-row-dot');
    expect(html).toContain('>07:10 AM<');
    expect(html).toContain('>Entered · Grade 7 – Rizal<');
    expect(html).toContain('aria-label="Cruz, Ana B., in school, Entered 07:10 AM, Grade 7 – Rizal, View history"');
  });
  it('shows an earlier tap with the day when there is none today', () => {
    const html = render({ data: learner({ today: { date: '2026-12-03' }, recent: [{ kind: 'out', scannedDate: '2026-12-03', scannedTime: '16:32' }] }) });
    expect(html).toContain('>Last tap: Left, 04:32 PM · Grade 7 – Rizal<');
    expect(html).toContain('>Yesterday<');
    expect(html).not.toContain('learner-row-dot');
  });
  it('says No tap yet for a learner who never tapped', () => {
    const html = render({});
    expect(html).toContain('>No tap yet · Grade 7 – Rizal<');
    expect(html).not.toContain('learner-row-time');
  });
  it('shows no dot after an exit today', () => {
    const html = render({ data: learner({ today: { date: TODAY, events: [{ kind: 'in', time: '07:10' }, { kind: 'out', time: '16:02' }] } }) });
    expect(html).toContain('>Left · Grade 7 – Rizal<');
    expect(html).not.toContain('learner-row-dot');
  });
  it('keeps the ended-access row', () => {
    const html = render({ data: null, error: 'permission-denied' });
    expect(html).toContain(S.accessEnded);
    expect(html).not.toContain('<button');
  });
});
