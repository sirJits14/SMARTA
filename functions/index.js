import { setGlobalOptions } from 'firebase-functions/v2';
import { onDocumentCreated, onDocumentDeleted, onDocumentWritten, onDocumentWrittenWithAuthContext } from 'firebase-functions/v2/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineString } from 'firebase-functions/params';
import { db, auth, messaging, bucket } from './src/admin.js';
import { handleScanEvent } from './src/handlers/scanEvent.js';
import { guardianIdentity, staffIdentity, schoolIdentity, passwordChangeIdentity, assertUnrestrictedSession, adminIdentity, toHttpsError } from './src/callable.js';
import { issueActivationCodes, reissueActivationCode, revokeCode, activateCode, acceptConsent } from './src/handlers/codes.js';
import { reissueClassActivationCode } from './src/handlers/adviserSlips.js';
import { endSchoolYear } from './src/handlers/schoolYear.js';
import { requestAccess, resolveAccessRequest, revokeLink, setActivationRestricted, changeLinkRelationship, correctLinkRelationship } from './src/handlers/links.js';
import { registerKiosk, deactivateKiosk, provisionKiosk, resetKioskPassword, deleteKiosk, setKioskMode } from './src/handlers/kiosks.js';
import { submitReport, resolveReport, correctEvent, addManualEvent } from './src/handlers/reports.js';
import { deleteGuardianAccount } from './src/handlers/account.js';
import { createStaffUser, updateStaffUser, setStaffUserDisabled, resetStaffPassword, deleteStaffUser, changeOwnPassword } from './src/handlers/users.js';
import { expireLinks, pruneDevices, reconcileEvents } from './src/handlers/scheduled.js';
import { auditSettingsChange } from './src/handlers/settingsAudit.js';
import { handleGuardianLinkWrite } from './src/handlers/guardianAudience.js';
import { handleAnnouncementWrite, publishDueAnnouncements, announcementAudienceCount } from './src/handlers/announcements.js';
import { getCoordinatorSectionOptions, updateCoordinatorSection } from './src/handlers/sections.js';
import { issueAdvisorySlips, revokeAdvisorySlip, listAdvisoryStatus, previewAdvisorySlip, redeemAdvisorySlip } from './src/handlers/advisorySlips.js';
import { activateFamilyCode } from './src/handlers/portalAccess.js';
import { getSchoolContext, requestSchoolRole, setAdvisoryRequestsEnabled, withdrawSchoolRequest, resolveSchoolRole, resolveSchoolRoles, replaceAdviser, assignSchoolRole, revokeSchoolRole, markSchoolOpened, getSchoolPendingCount } from './src/handlers/schoolAccess.js';
import { retireSubjectTeachers } from './src/handlers/retireSubjectTeachers.js';
import { getSchoolRoster, setSessionAbsence, getFamilyAttendance, getSchoolLearnerAttendance, getSchoolLearnerHistory, handleAttendanceCorrection, sendDueAttendanceUpdates } from './src/handlers/sessionAttendance.js';
import { getPortalAnnouncements, getPortalAnnouncement, savePortalAnnouncement } from './src/handlers/portalAnnouncements.js';
import { requestLearnerAdd, requestLearnerRemoval, withdrawLearnerRequest, getLearnerRequests, listLearnerRequests, resolveLearnerRequest, getLearnerRequestCount } from './src/handlers/learnerRequests.js';
import { saveStudentPhoto, getStudentPhoto, deletePhotoFile } from './src/handlers/studentPhotos.js';
import { issueTempPasses, revokeTempPass, reconcileTempPass } from './src/handlers/tempPasses.js';
import {
  requestTempPasses, withdrawTempPassRequest, getTempPassRequests, listTempPassRequests, fulfilTempPassRequests, markTempPassRequestsPrinted,
  declineTempPassRequest, approveTempPassRequests, getApprovedTempPasses,
} from './src/handlers/tempPassRequests.js';
import { savePrincipalSignature, removePrincipalSignature, getPrincipalSignature } from './src/handlers/principalSignature.js';
import { requestQrReprints, withdrawQrReprint, getQrReprintRequests, listQrReprintRequests, approveQrReprint, declineQrReprint, closePrintedQrReprints } from './src/handlers/qrReprints.js';
import { notePrintedFromQueue } from './src/handlers/qrPrintNotices.js';

setGlobalOptions({ region: 'asia-southeast1', minInstances: 0, maxInstances: 10, memory: '256MiB' });

export const PORTAL_URL = defineString('PORTAL_URL', { default: 'https://bnhs-parent.web.app' });

const deps = () => ({ db, auth, messaging, portalUrl: PORTAL_URL.value(), now: () => new Date() });

export const onScanEventCreated = onDocumentCreated({ document: 'scan_events/{eventId}', retry: true }, async (event) => {
  const snap = event.data;
  if (!snap) return;
  await handleScanEvent(deps(), { eventId: event.params.eventId, data: snap.data() });
});

const callDeps = () => ({ db, auth, now: () => new Date() });
const guardianCall = (fn) => onCall({ enforceAppCheck: true }, async (req) => {
  try {
    const identity = guardianIdentity(req);
    await assertUnrestrictedSession(db, req);
    return await fn({ ...callDeps(), ...identity }, req.data || {});
  } catch (e) { throw toHttpsError(e); }
});
const staffCall = (fn, options = {}) => onCall({ enforceAppCheck: true, ...options }, async (req) => {
  try { return await fn({ ...callDeps(), ...(await staffIdentity(db, auth, req)), authTime: req.auth.token.auth_time }, req.data || {}); } catch (e) { throw toHttpsError(e); }
});
const schoolCall = (fn, options = {}) => onCall({ enforceAppCheck: true, ...options }, async req => {
  try { return await fn({ ...callDeps(), ...(await schoolIdentity(db, auth, req)) }, req.data || {}); }
  catch (e) { throw toHttpsError(e); }
});
// Account management and every page behind it (Guardians, Settings) is
// administrator-only; coordinators reach none of these.
const adminCall = (fn) => onCall({ enforceAppCheck: true, timeoutSeconds: 60 }, async (req) => {
  try { return await fn({ ...callDeps(), ...(await adminIdentity(db, auth, req)) }, req.data || {}); } catch (e) { throw toHttpsError(e); }
});

export const issueActivationCodesFn = adminCall(issueActivationCodes);
export const reissueActivationCodeFn = adminCall(reissueActivationCode);
export const revokeCodeFn = adminCall(revokeCode);
export const activateCodeFn = guardianCall(activateFamilyCode);
export const acceptConsentFn = guardianCall(acceptConsent);
export const endSchoolYearFn = adminCall(endSchoolYear);

export const requestAccessFn = guardianCall(requestAccess);
export const resolveAccessRequestFn = adminCall(resolveAccessRequest);
export const revokeLinkFn = adminCall(revokeLink);
export const changeLinkRelationshipFn = guardianCall(changeLinkRelationship);
export const correctLinkRelationshipFn = adminCall(correctLinkRelationship);
export const setActivationRestrictedFn = adminCall(setActivationRestricted);
export const registerKioskFn = adminCall(registerKiosk);
export const deactivateKioskFn = adminCall(deactivateKiosk);
export const provisionKioskFn = adminCall(provisionKiosk);
export const resetKioskPasswordFn = adminCall(resetKioskPassword);
export const deleteKioskFn = adminCall(deleteKiosk);
export const setKioskModeFn = adminCall(setKioskMode);

export const submitReportFn = guardianCall(submitReport);
export const resolveReportFn = adminCall(resolveReport);
export const correctEventFn = adminCall(correctEvent);
export const addManualEventFn = adminCall(addManualEvent);
export const deleteGuardianAccountFn = guardianCall(deleteGuardianAccount);

export const createStaffUserFn = adminCall(createStaffUser);
export const updateStaffUserFn = adminCall(updateStaffUser);
export const setStaffUserDisabledFn = adminCall(setStaffUserDisabled);
export const resetStaffPasswordFn = adminCall(resetStaffPassword);
export const deleteStaffUserFn = adminCall(deleteStaffUser);
// Any active staff member, including one still on a temporary password.
export const changeOwnPasswordFn = onCall({ enforceAppCheck: true, timeoutSeconds: 60 }, async (req) => {
  try {
    return await changeOwnPassword({ ...callDeps(), ...(await passwordChangeIdentity(db, auth, req)) }, req.data || {});
  } catch (e) { throw toHttpsError(e); }
});

// Any active staff member; the handler checks the audience is in their scope.
export const announcementAudienceCountFn = staffCall(announcementAudienceCount);
export const getCoordinatorSectionOptionsFn = staffCall(getCoordinatorSectionOptions);
export const updateCoordinatorSectionFn = staffCall(updateCoordinatorSection);
// Administrators for every grade, coordinators for their own (spec 2026-10-19).
export const issueAdvisorySlipsFn = staffCall(issueAdvisorySlips, { timeoutSeconds: 300 });
export const revokeAdvisorySlipFn = staffCall(revokeAdvisorySlip);
export const listAdvisoryStatusFn = staffCall(listAdvisoryStatus);

export const getSchoolContextFn = schoolCall(getSchoolContext);
export const requestSchoolRoleFn = schoolCall(requestSchoolRole);
export const setAdvisoryRequestsEnabledFn = schoolCall(setAdvisoryRequestsEnabled);
export const resolveSchoolRoleFn = schoolCall(resolveSchoolRole);
export const assignSchoolRoleFn = schoolCall(assignSchoolRole);
export const revokeSchoolRoleFn = schoolCall(revokeSchoolRole);
export const withdrawSchoolRequestFn = schoolCall(withdrawSchoolRequest);
export const resolveSchoolRolesFn = schoolCall(resolveSchoolRoles);
export const replaceAdviserFn = schoolCall(replaceAdviser);
export const markSchoolOpenedFn = schoolCall(markSchoolOpened);
export const getSchoolPendingCountFn = schoolCall(getSchoolPendingCount);
export const previewAdvisorySlipFn = schoolCall(previewAdvisorySlip);
export const redeemAdvisorySlipFn = schoolCall(redeemAdvisorySlip);
export const getSchoolRosterFn = schoolCall(getSchoolRoster);
export const setSessionAbsenceFn = schoolCall(setSessionAbsence);
export const getFamilyAttendanceFn = guardianCall(getFamilyAttendance);
export const getSchoolLearnerAttendanceFn = schoolCall(getSchoolLearnerAttendance);
export const getSchoolLearnerHistoryFn = schoolCall(getSchoolLearnerHistory);
export const getPortalAnnouncementsFn = schoolCall(getPortalAnnouncements);
export const getPortalAnnouncementFn = schoolCall(getPortalAnnouncement);
export const savePortalAnnouncementFn = staffCall(savePortalAnnouncement);
// Advisers ask from the Parent App; an Administrator or whoever covers the grade decides in SIMS (spec 2026-10-22).
export const requestLearnerAddFn = schoolCall(requestLearnerAdd);
export const requestLearnerRemovalFn = schoolCall(requestLearnerRemoval);
export const withdrawLearnerRequestFn = schoolCall(withdrawLearnerRequest);
export const getLearnerRequestsFn = schoolCall(getLearnerRequests);
export const listLearnerRequestsFn = schoolCall(listLearnerRequests);
export const resolveLearnerRequestFn = schoolCall(resolveLearnerRequest);
export const getLearnerRequestCountFn = schoolCall(getLearnerRequestCount);
// Learner photos (spec 2026-11-27). The handlers decide who may see or replace one.
const photoCall = (fn) => schoolCall((deps, input) => fn({ ...deps, bucket: bucket() }, input));
export const saveStudentPhotoFn = photoCall(saveStudentPhoto);
export const getStudentPhotoFn = photoCall(getStudentPhoto);
// Advisers make a new parent activation slip for a learner in their class, no approval (spec 2026-12-04).
export const reissueClassActivationCodeFn = schoolCall(reissueClassActivationCode);
// Temporary ID passes (spec 2026-11-27): administrators, grade level coordinators and logistic operators issue;
// administrators revoke.
export const issueTempPassFn = staffCall(issueTempPasses, { timeoutSeconds: 120 });
export const revokeTempPassFn = adminCall(revokeTempPass);
// Adviser requests for temporary passes (spec 2026-11-27 requests): advisers file from the Parent App;
// administrators, grade level coordinators and logistic operators prepare, print or decline in SIMS.
export const requestTempPassesFn = schoolCall(requestTempPasses);
export const withdrawTempPassRequestFn = schoolCall(withdrawTempPassRequest);
export const getTempPassRequestsFn = schoolCall(getTempPassRequests);
export const listTempPassRequestsFn = staffCall(listTempPassRequests, { timeoutSeconds: 120 });
export const fulfilTempPassRequestsFn = staffCall(fulfilTempPassRequests, { timeoutSeconds: 120 });
export const markTempPassRequestsPrintedFn = staffCall(markTempPassRequestsPrinted);
export const declineTempPassRequestFn = staffCall(declineTempPassRequest);
// Passes the adviser prints (spec 2026-12-10): administrators and grade level coordinators approve.
export const approveTempPassRequestsFn = staffCall(approveTempPassRequests, { timeoutSeconds: 120 });
export const getApprovedTempPassesFn = schoolCall(getApprovedTempPasses);
// The principal's signature on temporary passes (spec 2026-12-10 new layout): administrators upload it in
// Settings; staff who print passes read it.
export const savePrincipalSignatureFn = adminCall(savePrincipalSignature);
export const removePrincipalSignatureFn = adminCall(removePrincipalSignature);
export const getPrincipalSignatureFn = staffCall(getPrincipalSignature);
// Adviser requests to reprint official QR cards (spec 2026-12-04): advisers file from the Parent App;
// administrators approve them into the Saved batch or decline them in SIMS.
export const requestQrReprintsFn = schoolCall(requestQrReprints);
export const withdrawQrReprintFn = schoolCall(withdrawQrReprint);
export const getQrReprintRequestsFn = schoolCall(getQrReprintRequests);
export const listQrReprintRequestsFn = adminCall(listQrReprintRequests);
export const approveQrReprintFn = adminCall(approveQrReprint);
export const declineQrReprintFn = adminCall(declineQrReprint);
// The pass is settled first, then printed QR requests, so a Storage failure only leaves the photo delete to retry.
export const onStudentWritten = onDocumentWritten({ document: 'students/{studentId}', retry: true }, async (event) => {
  const { studentId } = event.params;
  await reconcileTempPass(db, studentId);
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  // The photo delete runs even if closing QR requests fails; the failure is rethrown afterwards so retry re-runs both.
  let closeError = null;
  try {
    // A newly printed official card closes approved QR reprint requests (spec 2026-12-04).
    await closePrintedQrReprints(db, studentId, before, after);
  } catch (err) {
    closeError = err;
  }
  if (before?.photo && !event.data?.after?.exists) await deletePhotoFile(bucket(), studentId);
  if (closeError) throw closeError;
});
// A card printed from the Saved batch or Recently approved leaves its queue; the deletes tell the class
// adviser "QR Code printing is done" (spec 2026-12-05).
export const onIdCardBatchDeleted = onDocumentDeleted({ document: 'id_card_batch/{studentId}', retry: true },
  (event) => notePrintedFromQueue(db, event.params.studentId, event.data?.data()));
export const onIdCardApprovedDeleted = onDocumentDeleted({ document: 'id_card_approved/{studentId}', retry: true },
  (event) => notePrintedFromQueue(db, event.params.studentId, event.data?.data()));
export const onEnrollmentWritten = onDocumentWritten({ document: 'enrollments/{id}', retry: true }, async (event) => {
  const data = event.data?.after?.data() || event.data?.before?.data();
  if (typeof data?.studentId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(data.studentId)) await reconcileTempPass(db, data.studentId);
});
// The SF2 workbook for a section and month, built on the server so phones never load ExcelJS (spec 2026-10-22).
// The handler (and ExcelJS with it) loads on the first request, so it does not slow the cold start of every
// other callable, the kiosk scan included.
export const exportSchoolSf2Fn = schoolCall(
  async (deps, input) => (await import('./src/handlers/sf2Export.js')).exportSchoolSf2(deps, input),
  // A workbook build adds about 50 MB on top of a base of about 70 MB (measured), so five at once stay well
  // inside 512 MiB; the instance should not take dozens of requests at once.
  { memory: '512MiB', timeoutSeconds: 60, concurrency: 5 });
export const onAttendanceCorrectionCreated = onDocumentCreated(
  { document: 'attendance_corrections/{id}', retry: true }, event =>
    handleAttendanceCorrection(deps(), { id: event.params.id, data: event.data?.data() }));

const jobDeps = () => ({ db, auth, messaging, portalUrl: PORTAL_URL.value(), now: () => new Date() });
const SCHED = { timeZone: 'Asia/Manila', retryCount: 1 };

export const expireLinksJob = onSchedule({ schedule: '10 1 * * *', ...SCHED, timeoutSeconds: 540 }, () => expireLinks(jobDeps()));
export const pruneDevicesJob = onSchedule({ schedule: '40 1 * * *', ...SCHED }, () => pruneDevices(jobDeps()));
export const reconcileEventsJob = onSchedule({ schedule: '20 2 * * *', ...SCHED }, () => reconcileEvents(jobDeps()));
export const publishAnnouncementsJob = onSchedule({ schedule: '*/5 * * * *', ...SCHED }, () => publishDueAnnouncements(jobDeps()));
export const sendAttendanceUpdatesJob = onSchedule({ schedule: '* * * * *', ...SCHED, timeoutSeconds: 300 }, () => sendDueAttendanceUpdates(jobDeps()));

export const onParentPortalSettingsChanged = onDocumentWritten('settings/parent_portal', (event) =>
  auditSettingsChange(db, { before: event.data?.before?.data() || null, after: event.data?.after?.data() || null }));

// Keeps guardians/{uid}.audienceKeys (which announcements a guardian may
// read) in step with every activation, approval, revocation and expiry.
export const onGuardianLinkWritten = onDocumentWritten({ document: 'guardian_links/{linkId}', retry: true }, (event) =>
  handleGuardianLinkWrite(db, { before: event.data?.before?.data() || null, after: event.data?.after?.data() || null }));

// Audits every announcement change and sends its push at most once. With
// auth context so the audit names the staff member (authId) who wrote it.
export const onAnnouncementWritten = onDocumentWrittenWithAuthContext(
  { document: 'announcements/{id}', retry: true, timeoutSeconds: 300, memory: '512MiB' },
  (event) => handleAnnouncementWrite(deps(), {
    id: event.params.id, eventId: event.id, authId: event.authId, authType: event.authType,
    before: event.data?.before?.data() || null, after: event.data?.after?.data() || null,
  }));

// One-off cleanup after Subject Teacher was retired (spec 2026-10-20). {} counts; { apply: true } changes.
export const retireSubjectTeachersFn = onCall({ enforceAppCheck: true, timeoutSeconds: 540 }, async req => {
  try { return await retireSubjectTeachers({ ...callDeps(), ...(await schoolIdentity(db, auth, req)) }, req.data || {}); }
  catch (e) { throw toHttpsError(e); }
});
