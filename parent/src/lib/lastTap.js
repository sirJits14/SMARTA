// What a learner row says about the latest kiosk tap ({ kind, date, time } from shared/learnerTap.js).
import S from '../strings.js';
import { formatScanTime } from '../../../shared/dates.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayBefore = (yyyymmdd) => {
  const [y, m, d] = yyyymmdd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

// The right-hand label for a tap on an earlier day.
export function dayLabel(date, todayDate) {
  if (date === dayBefore(todayDate)) return S.tapYesterday;
  const [y, m, d] = date.split('-').map(Number);
  const label = `${MON[m - 1]} ${d}`;
  return String(y) === todayDate.slice(0, 4) ? label : `${label}, ${y}`;
}

const kindWord = (kind) => (kind === 'in' ? S.tapEntered : S.tapLeft);

// The preview text and right-hand label of a row on todayDate. inSchool: the tap is today's and an entrance.
export function tapLine(tap, todayDate, { none = S.tapNone } = {}) {
  if (!tap) return { text: none, when: '', inSchool: false };
  if (tap.date === todayDate) return { text: kindWord(tap.kind), when: formatScanTime(tap.time), inSchool: tap.kind === 'in' };
  return {
    text: S.tapEarlier.replace('{kind}', kindWord(tap.kind)).replace('{time}', formatScanTime(tap.time)),
    when: dayLabel(tap.date, todayDate),
    inSchool: false,
  };
}

const BADGES = { A: [S.badgeAbsent, 'alert'], L: [S.badgeLate, 'calm'], E: [S.badgeExcused, 'calm'] };
// The adviser's badge for one session: Flagged wins; Present and unrecorded show none.
export function statusBadge(row, session) {
  const status = row?.[session] || {};
  if (status.overrideActive) return { label: S.badgeFlagged, tone: 'alert' };
  const badge = BADGES[status.status];
  return badge ? { label: badge[0], tone: badge[1] } : null;
}

// The row's accessible name: "Dela Cruz, Juan S., in school, Entered 07:10 AM, Late".
export const rowLabel = ({ name, line, inSchool = false, badge = null, extra = [] }) => [
  name, inSchool && S.tapInSchool, [line.text, line.when].filter(Boolean).join(' '), badge?.label, ...extra,
].filter(Boolean).join(', ');
