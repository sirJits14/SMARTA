// Synthetic backend for the ID Cards page preview (tests/browser/id-cards.html). Everything lives in
// memory and lasts until the page reloads; nothing here reaches production services.
// ?fail=qr makes the QR reprint list fail. Approving Angelica Garcia's QR reprint always fails.
const YEAR = '2026-2027';
const params = new URLSearchParams(location.search);
const delay = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (code, message) => Object.assign(new Error(message), { code: `functions/${code}` });
const copy = (rows) => rows.map((r) => ({ ...r }));

const sections = [
  { id: 'g7-rizal', name: 'Rizal', gradeLevel: 7, schoolYear: YEAR },
  { id: 'g8-luna', name: 'Luna', gradeLevel: 8, schoolYear: YEAR },
];
const NAMES = [['Dela Cruz', 'Juan'], ['Santos', 'Maria'], ['Reyes', 'Jose'], ['Garcia', 'Angelica'],
  ['Bautista', 'Mark'], ['Ramos', 'Katrina'], ['Aquino', 'Paolo'], ['Mendoza', 'Ana']];
const students = NAMES.map(([lastName, firstName], i) => ({ id: `s${i + 1}`, lastName, firstName, sex: i % 2 ? 'F' : 'M', status: 'active',
  lrn: String(100000000001 + i), photo: i % 3 ? { path: `student_photos/s${i + 1}.jpg` } : null }));
// s1–s4 in Grade 7 Rizal, s5–s8 in Grade 8 Luna.
const enrollments = students.map((s, i) => ({ id: `${s.id}_${YEAR}`, studentId: s.id, sectionId: i < 4 ? 'g7-rizal' : 'g8-luna',
  gradeLevel: i < 4 ? 7 : 8, schoolYear: YEAR, status: 'enrolled' }));
const settings = { principalName: 'Paul O. Orong', principalTitle: 'Secondary Principal IV', passRequestsEnabled: true };
const approvedDocs = [{ id: 's8', approvedByName: 'Cleo Curriculum', requestId: 'R-s8', schoolYear: YEAR, approvedAt: null }];
const collections = { sections, students, enrollments, id_card_batch: [], temp_passes: [] };

const request = (id, studentId, over) => {
  const s = students.find((x) => x.id === studentId);
  const section = sections.find((x) => x.id === enrollments.find((e) => e.studentId === studentId).sectionId);
  return { id, studentId, displayName: `${s.firstName} ${s.lastName}`, lrn: s.lrn, sectionId: section.id, sectionName: section.name,
    gradeLevel: section.gradeLevel, reason: 'new', note: '', requestedByName: 'Ava Adviser', createdAt: Date.UTC(2026, 11, 10, 1),
    status: 'pending', blocker: null, ...over };
};
const passRequests = [
  request('p1', 's1', { method: 'self' }),
  request('p2', 's2', { method: 'self', reason: 'lost' }),
  request('p3', 's3', { method: 'self', blocker: 'official-printed' }),
  request('p4', 's5', { method: 'self', note: 'New transferee' }),
  request('p5', 's4', { method: 'office', reason: 'lost', note: 'Lost on the bus' }),
  request('p6', 's6', { method: 'office' }),
  request('p7', 's7', { method: 'office', status: 'printed' }),
  request('p8', 's8', { method: 'self', status: 'approved' }),
  request('p9', 's2', { method: 'office', status: 'declined' }),
].map((r) => ({ ...r, hasPhoto: !!students.find((s) => s.id === r.studentId).photo, prepared: false }));
const qrRequests = [
  request('q1', 's1', { reason: 'lost' }),
  request('q2', 's4', { reason: 'damaged' }),
  request('q3', 's6', { reason: 'lost', blocker: 'not-printed' }),
  request('q4', 's7', { reason: 'lost', status: 'approved', inBatch: false }),
  request('q5', 's8', { reason: 'damaged', status: 'approved', inBatch: true }),
  request('q6', 's5', { reason: 'lost', status: 'declined', declineReason: 'Card found' }),
  request('q7', 's3', { reason: 'damaged', status: 'printed' }),
].map((r) => ({ inBatch: false, declineReason: '', ...r }));

// A grade level coordinator sees only their grade, as on the server.
const visible = (r) => { const me = window.previewMe; return me?.role !== 'glc' || Number(me.gradeLevel) === r.gradeLevel; };

// src/hooks/useCollection.js
const resource = (data) => ({ data, loading: false, error: null, retry() {} });
export const useCollectionResource = (path) => resource(collections[path] ?? []);
export const useStaffCollectionResource = (path) => resource(collections[path] ?? []);
export const useSchoolYearEnrollments = (schoolYear) => resource(enrollments.filter((e) => e.schoolYear === schoolYear));
export const useDocResource = (path) => resource(path === 'settings/app' ? settings : null);
export const useSharedQueryResource = (key) => resource(key === 'id_card_approved|all' ? approvedDocs : []);

// src/data/tempPasses.js
export async function listTempPassRequests(status) {
  await delay();
  return { requests: copy(passRequests.filter((r) => r.status === status && visible(r))), truncated: false };
}
export async function approveTempPassRequests(requestIds) {
  await delay();
  const approved = [];
  const skipped = [];
  for (const requestId of requestIds) {
    const r = passRequests.find((x) => x.id === requestId);
    if (!r || r.status !== 'pending' || r.method !== 'self') skipped.push({ requestId, studentId: r?.studentId ?? '', reason: 'not-pending' });
    else if (r.blocker) skipped.push({ requestId, studentId: r.studentId, reason: r.blocker });
    else { r.status = 'approved'; approved.push({ requestId, studentId: r.studentId }); }
  }
  return { approved, skipped };
}
export async function declineTempPassRequest(requestId) {
  await delay();
  const r = passRequests.find((x) => x.id === requestId);
  if (!r || r.status !== 'pending') throw fail('failed-precondition', 'This request is no longer waiting.');
  r.status = 'declined';
  return { ok: true };
}
const notInPreview = async () => { await delay(); throw fail('unavailable', 'Printing is not available in this preview.'); };
export const issueTempPasses = notInPreview;
export const revokeTempPass = notInPreview;
export const fulfilTempPassRequests = notInPreview;
export const markTempPassRequestsPrinted = notInPreview;

// src/data/qrReprints.js
export async function listQrReprintRequests(status) {
  await delay();
  if (params.get('fail') === 'qr') throw fail('unavailable', 'Synthetic failure');
  return { requests: copy(qrRequests.filter((r) => r.status === status)), truncated: false };
}
export async function approveQrReprint(requestId) {
  await delay();
  if (requestId === 'q2') throw fail('failed-precondition', 'The card for this LRN was never printed.');
  const r = qrRequests.find((x) => x.id === requestId);
  if (!r || !['pending', 'approved'].includes(r.status)) throw fail('failed-precondition', 'This request is no longer open.');
  r.status = 'approved';
  r.inBatch = true;
  return { ok: true };
}
export async function declineQrReprint(requestId, reason) {
  await delay();
  const r = qrRequests.find((x) => x.id === requestId);
  if (!r || !['pending', 'approved'].includes(r.status)) throw fail('failed-precondition', 'This request is no longer open.');
  r.status = 'declined';
  r.declineReason = reason;
  r.inBatch = false;
  return { ok: true };
}
