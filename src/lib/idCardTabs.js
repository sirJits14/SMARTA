import { isAdmin } from './access.js';
import { canApprovePasses, canManagePasses } from '../../shared/tempPass.js';
import { isSelfPrint } from '../../shared/tempPassRequests.js';

// The ID Cards page (spec 2026-12-12): two groups, one tab per step of the work. `count` names the
// entry of the page's counts that the tab shows.
const QR_TABS = [
  { key: 'qr-requests', label: 'Reprint requests', count: 'qrWaiting' },
  { key: 'qr-new', label: 'New learners', count: 'newLearners' },
  { key: 'qr-batch', label: 'Saved batch' },
  { key: 'qr-section', label: 'Print by section' },
  { key: 'qr-history', label: 'Request history' },
];
const PASS_TABS = [
  { key: 'pass-approve', label: 'To approve', count: 'toApprove' },
  { key: 'pass-print', label: 'To print', count: 'toPrint' },
  { key: 'pass-section', label: 'Print by section' },
  { key: 'pass-history', label: 'Request history' },
];

// Official QR cards are for administrators; temporary passes for everyone who handles them.
// Logistic operators print at the office but never approve, so they have no To approve.
export function idCardGroups(me) {
  const groups = [];
  if (isAdmin(me)) groups.push({ key: 'qr', label: 'Official QR ID', tabs: QR_TABS });
  if (canManagePasses(me)) {
    groups.push({ key: 'pass', label: 'Temporary pass',
      tabs: canApprovePasses(me) ? PASS_TABS : PASS_TABS.filter((t) => t.key !== 'pass-approve') });
  }
  return groups;
}

// Which waiting lists the page loads. The server lists QR reprint requests for administrators only.
export const waitingLists = (me) => ({ passes: canManagePasses(me), qr: isAdmin(me) });

export const tabKeys = (groups) => groups.flatMap((g) => g.tabs.map((t) => t.key));
export const groupOf = (groups, key) => groups.find((g) => g.tabs.some((t) => t.key === key)) ?? null;

// Tab keys a browser saved before the change.
const LEGACY = { section: 'qr-section', queue: 'qr-batch', qr: 'qr-requests', approved: 'qr-new', temp: 'pass-section' };
export function legacyTabKey(saved, me) {
  if (saved === 'requests') return canApprovePasses(me) ? 'pass-approve' : 'pass-print';
  return LEGACY[saved] ?? saved;
}

// The saved tab when the role has it; otherwise To approve, or To print for a logistic operator.
// '' when the role has no tabs. (Counts arrive after the page opens, so the page never jumps to them.)
export function landingTab(saved, me) {
  const keys = tabKeys(idCardGroups(me));
  const key = legacyTabKey(saved, me);
  if (keys.includes(key)) return key;
  return ['pass-approve', 'pass-print'].find((k) => keys.includes(k)) ?? keys[0] ?? '';
}

// Waiting pass requests by who prints them: the adviser (To approve) or the office (To print).
// A request without a method is an office one.
export function splitWaiting(requests = []) {
  const toApprove = [];
  const toPrint = [];
  for (const r of requests) (isSelfPrint(r) ? toApprove : toPrint).push(r);
  return { toApprove, toPrint };
}

// A count shows only above zero; `+` when the list was cut at 200; nothing when it failed to load.
export function countText(count, truncated = false, failed = false) {
  if (failed || !(count > 0)) return '';
  return `${count}${truncated ? '+' : ''}`;
}
export function countLabel(label, count, truncated = false, failed = false) {
  const text = countText(count, truncated, failed);
  return text ? `${label} · ${text}` : label;
}

// A group's total, from the counts of its tabs that loaded.
// counts: { [tab.count]: { count, truncated?, failed? } }.
export function groupCount(group, counts) {
  let count = 0;
  let truncated = false;
  for (const tab of group.tabs) {
    const entry = tab.count ? counts[tab.count] : null;
    if (!entry || entry.failed) continue;
    count += entry.count ?? 0;
    truncated = truncated || !!entry.truncated;
  }
  return { count, truncated };
}
