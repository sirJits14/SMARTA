// A learner's latest kiosk tap and the A–Z order of a class, shared by the
// Parent App and the roster function so both read a learner the same way.
const KINDS = new Set(['in', 'out']);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const tap = (kind, date, time) => (KINDS.has(kind) && DATE.test(date || '') && HHMM.test(time || '') ? { kind, date, time } : null);

// Today's taps, earliest first. Older summaries keep only firstIn/lastOut; their status says which came last.
function todayEvents(today) {
  if (Array.isArray(today.events)) return today.events;
  const legacy = [
    today.firstIn && { kind: 'in', time: today.firstIn.time },
    today.lastOut && { kind: 'out', time: today.lastOut.time },
  ].filter(Boolean);
  if (today.status === 'in') legacy.reverse();
  return legacy;
}

// summary is learners/{id} ({ today, recent }, recent newest first). The newest tap of todayDate,
// else the newest recorded tap before it, as { kind, date, time }; null when there is none.
export function latestTap(summary, todayDate) {
  const today = summary?.today;
  if (today && today.date === todayDate) {
    const events = todayEvents(today);
    const last = events[events.length - 1];
    const found = last && tap(last.kind, todayDate, last.time);
    if (found) return found;
  }
  const recent = Array.isArray(summary?.recent) ? summary.recent : [];
  for (const entry of recent) {
    if (typeof entry?.scannedDate !== 'string' || entry.scannedDate >= todayDate) continue;
    const found = tap(entry.kind, entry.scannedDate, entry.scannedTime);
    if (found) return found;
  }
  return null;
}

const GATE = [['timeIn', 'in'], ['timeOut', 'out'], ['pmTimeIn', 'in'], ['pmTimeOut', 'out']];
// A past day on the adviser's roster: the latest of the day's gate times; at the same minute the later field wins.
export function gateTap(gate, date) {
  let best = null;
  for (const [key, kind] of GATE) {
    const found = tap(kind, date, gate?.[key]);
    if (found && (!best || found.time >= best.time)) best = found;
  }
  return best;
}

const byText = (a, b) => String(a || '').localeCompare(String(b || ''), 'en', { sensitivity: 'base' });
// A–Z by last name, then first name, then studentId; case and accents ignored.
export const compareLearners = (a, b) => byText(a.lastName, b.lastName) || byText(a.firstName, b.firstName) || byText(a.studentId, b.studentId);
