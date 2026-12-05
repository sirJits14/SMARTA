import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import { QrReprintList, QrReprintHistory } from './QrReprintSheet.jsx';

vi.mock('../../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

const learners = [
  { studentId: 'S1', displayName: 'ABAD, BEN', blocker: null },
  { studentId: 'S3', displayName: 'DIZON, DAN', blocker: 'not-printed' },
];
const list = (props) => renderToStaticMarkup(createElement(QrReprintList, {
  learners, picks: {}, note: '', busy: false, error: '', onToggle() {}, onChoose() {}, onNote() {}, onSend() {}, onClose() {}, ...props,
}));
const row = (html, name) => html.split('<li').find((part) => part.includes(name)) || '';
const sendButton = (html) => html.match(/<button[^>]*class="p-btn p-btn--solid[^>]*>[^<]*<\/button>/)?.[0] || '';

describe('QrReprintList', () => {
  it('disables a learner whose card was never printed and says why', () => {
    const blocked = row(list(), 'DIZON, DAN');
    expect(blocked).toContain('disabled=""');
    expect(blocked).toContain(S.qrBlockedNotPrinted);
  });
  it('asks Lost or Damaged for every learner and holds Send until each ticked learner has one', () => {
    expect(row(list(), 'ABAD, BEN')).toContain(S.passRequestLost);
    expect(sendButton(list({ picks: { S1: '' } }))).toContain('disabled=""');
    expect(list({ picks: { S1: '' } })).toContain(S.qrRequestChooseOne.replace('{n}', 1));
    expect(sendButton(list({ picks: { S1: 'lost' } }))).not.toContain('disabled=""');
  });
});

describe('QrReprintHistory', () => {
  it('shows statuses, the decline reason, and Withdraw only while waiting', () => {
    const html = renderToStaticMarkup(createElement(QrReprintHistory, { busy: false, onWithdraw() {}, requests: [
      { id: 'r1', displayName: 'ABAD, BEN', reason: 'lost', note: '', status: 'pending', declineReason: '' },
      { id: 'r2', displayName: 'CRUZ, CARLA', reason: 'damaged', note: '', status: 'approved', declineReason: '' },
      { id: 'r3', displayName: 'DIZON, DAN', reason: 'lost', note: '', status: 'declined', declineReason: 'Card found' },
    ] }));
    expect(html).toContain(S.qrRequestApproved);
    expect(html).toContain('Card found');
    expect(html.match(new RegExp(S.passRequestWithdraw, 'g'))).toHaveLength(2); // label + aria-label of the one button
  });
  it('shows queued and done rows without Withdraw', () => {
    const html = renderToStaticMarkup(createElement(QrReprintHistory, { busy: false, onWithdraw() {}, requests: [
      { id: 'queued_S3', kind: 'queued', studentId: 'S3', displayName: 'DIZON, DAN', reason: '', note: '', status: 'queued', declineReason: '', createdAt: 1, decidedAt: null },
      { id: 'S4_7000', kind: 'done', studentId: 'S4', displayName: 'ELLA, EVE', reason: '', note: '', status: 'done', declineReason: '', createdAt: 7000, decidedAt: 7000 },
    ] }));
    expect(html).toContain('Waiting for print');
    expect(html).toContain('Added by the ID office — no need to request.');
    expect(html).toContain('QR Code printing is done');
    expect(html).not.toContain(S.passRequestWithdraw);
  });
  it('says when there are none', () => {
    expect(renderToStaticMarkup(createElement(QrReprintHistory, { requests: [], busy: false, onWithdraw() {} }))).toContain(S.qrRequestEmpty);
  });
});
