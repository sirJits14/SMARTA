import { describe, expect, it } from 'vitest';
import { countLabel, countText, groupCount, groupOf, idCardGroups, landingTab, legacyTabKey, splitWaiting, tabKeys, waitingLists } from './idCardTabs.js';

const admin = { role: 'admin' };
const glc = { role: 'glc', gradeLevel: 8 };
const logistic = { role: 'logistic' };
const academic = { role: 'jhs_coord' };
const shape = (me) => idCardGroups(me).map((g) => [g.label, g.tabs.map((t) => t.label)]);

describe('idCardGroups', () => {
  it('gives administrators both groups, Official QR ID first', () => {
    expect(shape(admin)).toEqual([
      ['Official QR ID', ['Reprint requests', 'New learners', 'Saved batch', 'Print by section', 'Request history']],
      ['Temporary pass', ['To approve', 'To print', 'Print by section', 'Request history']],
    ]);
  });
  it('gives a grade level coordinator the temporary pass group only, with To approve', () => {
    expect(shape(glc)).toEqual([['Temporary pass', ['To approve', 'To print', 'Print by section', 'Request history']]]);
  });
  it('gives a logistic operator the temporary pass group without To approve', () => {
    expect(shape(logistic)).toEqual([['Temporary pass', ['To print', 'Print by section', 'Request history']]]);
  });
  it('gives a coordinator with no grade, and an academic coordinator, nothing', () => {
    expect(idCardGroups({ role: 'glc' })).toEqual([]);
    expect(idCardGroups(academic)).toEqual([]);
  });
});

describe('waitingLists', () => {
  it('loads the QR reprint list for administrators only', () => {
    expect(waitingLists(admin)).toEqual({ passes: true, qr: true });
    expect(waitingLists(glc)).toEqual({ passes: true, qr: false });
    expect(waitingLists(logistic)).toEqual({ passes: true, qr: false });
    expect(waitingLists(academic)).toEqual({ passes: false, qr: false });
  });
});

describe('legacyTabKey and landingTab', () => {
  it('maps every tab key saved before the change', () => {
    expect(['section', 'queue', 'qr', 'approved', 'temp'].map((k) => legacyTabKey(k, admin)))
      .toEqual(['qr-section', 'qr-batch', 'qr-requests', 'qr-new', 'pass-section']);
    expect(legacyTabKey('requests', admin)).toBe('pass-approve');
    expect(legacyTabKey('requests', glc)).toBe('pass-approve');
    expect(legacyTabKey('requests', logistic)).toBe('pass-print');
    expect(legacyTabKey('pass-history', admin)).toBe('pass-history');
  });
  it('opens the saved tab when the role has it', () => {
    expect(landingTab('qr-batch', admin)).toBe('qr-batch');
    expect(landingTab('qr', admin)).toBe('qr-requests');
    expect(landingTab('pass-history', logistic)).toBe('pass-history');
  });
  it('otherwise opens To approve, or To print for a logistic operator', () => {
    expect(landingTab('', admin)).toBe('pass-approve');
    expect(landingTab('qr-batch', glc)).toBe('pass-approve');
    expect(landingTab('pass-approve', logistic)).toBe('pass-print');
    expect(landingTab('nonsense', logistic)).toBe('pass-print');
    expect(landingTab('', academic)).toBe('');
  });
});

describe('groupOf and tabKeys', () => {
  it('finds the group a tab belongs to', () => {
    const groups = idCardGroups(admin);
    expect(tabKeys(groups)).toHaveLength(9);
    expect(groupOf(groups, 'qr-new').key).toBe('qr');
    expect(groupOf(groups, 'pass-print').key).toBe('pass');
    expect(groupOf(groups, 'missing')).toBe(null);
  });
});

describe('splitWaiting', () => {
  it('sends adviser-print requests to To approve and the rest to To print', () => {
    const rows = [{ id: '1', method: 'self' }, { id: '2', method: 'office' }, { id: '3' }, { id: '4', method: 'self', blocker: 'inactive' }];
    const { toApprove, toPrint } = splitWaiting(rows);
    expect(toApprove.map((r) => r.id)).toEqual(['1', '4']);
    expect(toPrint.map((r) => r.id)).toEqual(['2', '3']);
    expect(splitWaiting()).toEqual({ toApprove: [], toPrint: [] });
  });
});

describe('counts', () => {
  it('shows a count only above zero, with + for a cut list, and nothing when it failed', () => {
    expect(countText(0)).toBe('');
    expect(countText(7)).toBe('7');
    expect(countText(200, true)).toBe('200+');
    expect(countText(5, false, true)).toBe('');
    expect(countLabel('To print', 7)).toBe('To print · 7');
    expect(countLabel('To print', 37, true)).toBe('To print · 37+');
    expect(countLabel('To print', 0)).toBe('To print');
    expect(countLabel('To print', 4, false, true)).toBe('To print');
  });
  it('adds up a group from the counts that loaded', () => {
    const [qr, pass] = idCardGroups(admin);
    const counts = { qrWaiting: { count: 3 }, newLearners: { count: 2 }, toApprove: { count: 5, truncated: true }, toPrint: { count: 4, failed: true } };
    expect(groupCount(qr, counts)).toEqual({ count: 5, truncated: false });
    expect(groupCount(pass, counts)).toEqual({ count: 5, truncated: true });
    expect(groupCount(pass, {})).toEqual({ count: 0, truncated: false });
  });
});
