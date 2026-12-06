import { collection, getDocs, limit, orderBy, query, startAfter, where, Timestamp } from 'firebase/firestore';
import { db } from '../firebase.js';
import { BATCH_LOG } from '../../shared/idCardBatchLog.js';

// Saved batch › History reads (spec 2026-12-06), one page at a time, newest first. A picked learner reads
// their whole timeline across school years; otherwise the current school year, from an optional start time.
// Each shape has its index in firestore.indexes.json.
export const BATCH_LOG_PAGE = 50;

export function batchLogQuery({ schoolYear, studentId = null, event = null, fromMs = null, after = null }) {
  const parts = [collection(db, BATCH_LOG)];
  parts.push(studentId ? where('studentId', '==', studentId) : where('schoolYear', '==', schoolYear));
  if (event) parts.push(where('event', '==', event));
  if (fromMs != null) parts.push(where('at', '>=', Timestamp.fromMillis(fromMs)));
  parts.push(orderBy('at', 'desc'));
  if (after) parts.push(startAfter(after));
  parts.push(limit(BATCH_LOG_PAGE));
  return query(...parts);
}

export async function fetchBatchLogPage(filters) {
  const snap = await getDocs(batchLogQuery(filters));
  return { rows: snap.docs.map((d) => ({ id: d.id, ...d.data() })), last: snap.docs.at(-1) ?? null, more: snap.size === BATCH_LOG_PAGE };
}
