import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import { PassRequestAnswer, PassRequestChoosing, PassRequestList, PassRequestHistory, answerErrorFor } from './PassRequestSheet.jsx';
import { PASS_REQUESTS_CLOSED } from '../../../../shared/tempPassRequests.js';

vi.mock('../../firebase.js', () => ({ app: {}, db: {}, auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

const learners = [
  { studentId: 'S1', displayName: 'ABAD, BEN', hasPhoto: false, hasActivePass: false, blocker: null },
  { studentId: 'S2', displayName: 'CRUZ, CARLA', hasPhoto: true, hasActivePass: true, blocker: null },
  { studentId: 'S3', displayName: 'DIZON, DAN', hasPhoto: true, hasActivePass: true, blocker: 'already-requested' },
];
const list = (props) => renderToStaticMarkup(createElement(PassRequestList, {
  learners, picks: {}, note: '', busy: false, loading: false, error: '', method: 'office', onMethod() {}, onToggle() {}, onChoose() {}, onNote() {}, onSend() {}, onClose() {}, ...props,
}));
const row = (html, name) => html.split('<li').find((part) => part.includes(name)) || '';
const sendButton = (html) => html.match(/<button[^>]*class="p-btn p-btn--solid[^>]*>[^<]*<\/button>/)?.[0] || '';
const inputs = (html, type) => html.match(new RegExp(`<input[^>]*type="${type}"[^>]*>`, 'g')) || [];

describe('PassRequestList', () => {
  it('marks the learners without a photo, and still lets them be chosen', () => {
    const html = list();
    expect(row(html, 'ABAD, BEN')).toContain(S.passRequestNoPhoto);
    expect(row(html, 'CRUZ, CARLA')).not.toContain(S.passRequestNoPhoto);
    expect(inputs(row(html, 'ABAD, BEN'), 'checkbox')[0]).not.toContain('disabled=""');
  });
  it('disables a blocked learner and says why', () => {
    const blocked = row(list({ picks: { S3: 'lost' } }), 'DIZON, DAN');
    const [box] = inputs(blocked, 'checkbox');
    expect(box).toContain('disabled=""');
    expect(box).not.toContain('checked=""');
    expect(blocked).toContain(S.passBlockedRequested);
    expect(inputs(blocked, 'radio').filter((i) => i.includes('name="pass-reason-'))).toEqual([]);
  });
  it('asks Lost or Damaged only for a learner who already has a pass', () => {
    const html = list();
    const replace = row(html, 'CRUZ, CARLA');
    expect(replace).toContain(S.passRequestReplaceHint);
    expect(inputs(replace, 'radio')).toHaveLength(2);
    expect(replace).toContain(`>${S.passRequestLost}<`);
    expect(replace).toContain(`>${S.passRequestDamaged}<`);
    expect(inputs(row(html, 'ABAD, BEN'), 'radio')).toEqual([]);
  });
  it('names the learner in each Lost or Damaged question for screen readers', () => {
    expect(row(list(), 'CRUZ, CARLA')).toContain(`<legend><span class="sr-only">CRUZ, CARLA: </span>${S.passRequestReplaceHint}</legend>`);
  });
  it('holds the send while a ticked learner with a pass has no Lost or Damaged choice, and says so', () => {
    const one = list({ picks: { S1: '', S2: '' } });
    expect(sendButton(one)).toContain('disabled=""');
    expect(one).toContain('Choose Lost or Damaged for 1 ticked learner, or untick them.');
    const two = list({ learners: [...learners, { studentId: 'S4', displayName: 'EVA, ELLA', hasPhoto: true, hasActivePass: true, blocker: null }], picks: { S2: '', S4: 'new' } });
    expect(sendButton(two)).toContain('disabled=""');
    expect(two).toContain('Choose Lost or Damaged for 2 ticked learners, or untick them.');
    // In the foot, beside the button it holds back.
    expect(one.indexOf('class="pass-foot"')).toBeLessThan(one.indexOf('Choose Lost or Damaged for'));
  });
  it('says nothing about a choice once every ticked learner can be sent', () => {
    // A learner who is unticked or blocked needs no choice.
    for (const picks of [{}, { S1: '' }, { S2: 'lost' }, { S1: '', S3: '' }]) expect(list({ picks }), JSON.stringify(picks)).not.toContain('Choose Lost or Damaged for');
  });
  it('counts only the learners ready to send', () => {
    expect(sendButton(list())).toContain(`${S.passRequestSend} (0)`);
    expect(sendButton(list())).toContain('disabled=""');
    expect(sendButton(list({ picks: { S1: '', S2: '' } }))).toContain(`${S.passRequestSend} (1)`);
    const ready = sendButton(list({ picks: { S1: '', S2: 'damaged', S3: '' } }));
    expect(ready).toContain(`${S.passRequestSend} (2)`);
    expect(ready).not.toContain('disabled=""');
  });
  it('locks every control while sending', () => {
    const html = list({ picks: { S1: '' }, busy: true });
    expect(sendButton(html)).toContain('disabled=""');
    expect(sendButton(html)).toContain(S.learnerSending);
    for (const box of inputs(html, 'checkbox')) expect(box).toContain('disabled=""');
    expect(html.match(/<textarea[^>]*>/)[0]).toContain('disabled=""');
  });
  it('holds the send while the list is being refreshed', () => {
    expect(sendButton(list({ picks: { S1: '' }, loading: true }))).toContain('disabled=""');
  });
  it('limits the note to 500 characters and counts them', () => {
    const html = list({ note: 'Field trip' });
    expect(html).toContain(S.passRequestNote);
    expect(html.match(/<textarea[^>]*>/)[0]).toContain('maxLength="500"');
    expect(html).toContain('10/500');
  });
  it('stops at 40 chosen learners and says so', () => {
    const many = Array.from({ length: 42 }, (_, i) => ({ studentId: `M${i}`, displayName: `LEARNER ${i}`, hasPhoto: true, hasActivePass: false, blocker: null }));
    const picks = Object.fromEntries(many.slice(0, 40).map((l) => [l.studentId, '']));
    const html = list({ learners: many, picks });
    const boxes = inputs(html, 'checkbox');
    expect(boxes[0]).not.toContain('disabled=""');
    expect(boxes[41]).toContain('disabled=""');
    expect(html).toContain('You can send up to 40 learners at a time.');
    expect(list()).not.toContain('You can send up to 40 learners at a time.');
  });
  it('shows an error beside the send button, and says when the class is empty', () => {
    expect(list({ error: 'You already have 40 requests waiting.' })).toContain('You already have 40 requests waiting.');
    expect(list({ learners: [] })).toContain(S.sf2NoLearners);
  });
});

describe('PassRequestAnswer', () => {
  const answer = (props) => renderToStaticMarkup(createElement(PassRequestAnswer, { answer: null, error: '', ...props }));
  it('is empty before anything was sent or withdrawn', () => {
    expect(answer()).toBe('');
  });
  it('announces why a withdrawal failed', () => {
    const html = answer({ error: 'This pass is already being printed. Ask the ID office.' });
    expect(html).toContain('role="alert"');
    expect(html).toContain('This pass is already being printed. Ask the ID office.');
  });
  it('shows what was sent and who was skipped', () => {
    const html = answer({ answer: { message: S.passRequestSent, skipped: [{ studentId: 'S2', name: 'CRUZ, CARLA', text: S.passBlockedRequested }] } });
    expect(html).toContain(S.passRequestSent);
    expect(html).toContain(S.passRequestSkipped);
    expect(html).toContain('CRUZ, CARLA');
    expect(html).toContain(S.passBlockedRequested);
    expect(answer({ answer: { message: S.passRequestSent, skipped: [] } })).not.toContain(S.passRequestSkipped);
  });
});

describe('PassRequestHistory', () => {
  const base = { studentId: 'S1', note: '', declineReason: '', prepared: false };
  const requests = [
    { ...base, id: 'r1', displayName: 'ABAD, BEN', reason: 'new', status: 'pending' },
    { ...base, id: 'r2', displayName: 'CRUZ, CARLA', reason: 'lost', status: 'pending', prepared: true },
    { ...base, id: 'r3', displayName: 'DIZON, DAN', reason: 'damaged', note: 'Torn', status: 'printed' },
    { ...base, id: 'r4', displayName: 'EVA, ELLA', reason: 'new', status: 'declined', declineReason: 'Official ID is ready' },
    { ...base, id: 'r5', displayName: 'FAJARDO, FE', reason: 'new', status: 'withdrawn' },
  ];
  const history = (props) => renderToStaticMarkup(createElement(PassRequestHistory, { requests, busy: false, onWithdraw() {}, ...props }));

  it('shows a status chip on every request', () => {
    const html = history();
    expect(row(html, 'ABAD, BEN')).toContain(`>${S.passRequestWaiting}<`);
    expect(row(html, 'DIZON, DAN')).toContain(`>${S.passRequestPrinted}<`);
    expect(row(html, 'EVA, ELLA')).toContain(`>${S.passRequestDeclined}<`);
    expect(row(html, 'FAJARDO, FE')).toContain(`>${S.passRequestWithdrawn}<`);
  });
  it('shows the replacement reason, the note and the decline reason', () => {
    const html = history();
    expect(row(html, 'DIZON, DAN')).toContain('Damaged · Torn');
    expect(row(html, 'EVA, ELLA')).toContain('Official ID is ready');
  });
  it('offers Withdraw only for a waiting request that is not being printed', () => {
    const html = history();
    expect(html.split(`>${S.passRequestWithdraw}</button>`)).toHaveLength(2);
    expect(row(html, 'ABAD, BEN')).toContain(`>${S.passRequestWithdraw}</button>`);
    expect(row(html, 'CRUZ, CARLA')).not.toContain('<button');
    expect(row(html, 'CRUZ, CARLA')).toContain(S.passRequestPreparing);
    expect(row(html, 'ABAD, BEN')).not.toContain(S.passRequestPreparing);
  });
  it('locks Withdraw while busy', () => {
    expect(history({ busy: true }).match(/<button[^>]*>/)[0]).toContain('disabled=""');
  });
  it('shows an approved request as Approved while printable and Ended after', () => {
    const approved = { ...base, reason: 'new', status: 'approved', method: 'self' };
    const html = history({ requests: [{ ...approved, id: 'a', displayName: 'ABAD, BEN', printable: true }, { ...approved, id: 'b', displayName: 'CRUZ, CARLA', printable: false }] });
    expect(row(html, 'ABAD, BEN')).toContain(`>${S.passRequestApproved}<`);
    expect(row(html, 'CRUZ, CARLA')).toContain(`>${S.passRequestEnded}<`);
    expect(html).not.toContain(S.passRequestWithdraw);
  });
  it('says when there is nothing yet', () => {
    expect(history({ requests: [] })).toContain(S.passRequestEmpty);
  });
});

describe('who prints', () => {
  it('offers both choices with neither preselected, and holds the send until one is made', () => {
    const html = list({ picks: { S1: '' }, method: '' });
    for (const text of [S.passMethodTitle, S.passMethodOffice, S.passMethodOfficeHint, S.passMethodMissing]) expect(html).toContain(text);
    const radios = inputs(html, 'radio').filter((i) => i.includes('name="pass-method"'));
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).not.toContain('checked=""');
    expect(sendButton(html)).toContain('disabled=""');
    expect(sendButton(list({ picks: { S1: '' }, method: 'self' }))).not.toContain('disabled=""');
  });
  it('does not ask before a learner is ticked', () => {
    expect(list({ picks: {}, method: '' })).not.toContain(S.passMethodMissing);
  });
});

describe('requests switched off', () => {
  const choosing = (props) => renderToStaticMarkup(createElement(PassRequestChoosing, {
    learners, picks: { S1: '' }, note: '', busy: false, loading: false, error: '', method: 'office', onMethod() {}, onToggle() {}, onChoose() {}, onNote() {}, onSend() {}, onClose() {}, ...props,
  }));
  it('uses the same words as the server', () => {
    expect(S.passRequestClosed).toBe(PASS_REQUESTS_CLOSED);
  });
  it('shows the closed message in place of the learners, the note and Send', () => {
    const html = choosing({ closed: true });
    expect(html).toContain(S.passRequestClosed);
    expect(html).toContain('role="status"');
    for (const gone of ['<input', '<textarea', '<button', 'ABAD, BEN']) expect(html).not.toContain(gone);
  });
  it('shows the class list when requests are open', () => {
    const html = choosing({ closed: false });
    expect(html).toContain('ABAD, BEN');
    expect(html).toContain(S.passRequestSend);
    expect(html).not.toContain(S.passRequestClosed);
  });
  it('does not repeat the closed refusal above the closed message, but shows any other failure', () => {
    expect(answerErrorFor({ listShown: false, closed: true, error: S.passRequestClosed })).toBe('');
    expect(answerErrorFor({ listShown: false, closed: true, error: 'No connection.' })).toBe('No connection.');
    expect(answerErrorFor({ listShown: false, closed: false, error: 'No connection.' })).toBe('No connection.');
    // With the list on screen the error sits beside Send instead.
    expect(answerErrorFor({ listShown: true, closed: false, error: 'No connection.' })).toBe('');
  });
});
