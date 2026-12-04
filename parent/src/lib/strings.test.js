import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import S, { FORBIDDEN } from '../strings.js';

describe('strings', () => {
  // In an object literal the later duplicate key silently wins, so a new string can change an old one's wording.
  it('never reuses a key with different text', () => {
    const lines = readFileSync(new URL('../strings.js', import.meta.url), 'utf8').split(/\r?\n/);
    const seen = new Map();
    const clashes = [];
    for (const line of lines) {
      const match = /^ {2}([A-Za-z_$][\w$]*):/.exec(line);
      if (!match) continue;
      const text = line.trim();
      if (seen.has(match[1]) && seen.get(match[1]) !== text) clashes.push(match[1]);
      seen.set(match[1], text);
    }
    expect(clashes, `strings.js defines these keys twice with different text: ${clashes.join(', ')}`).toEqual([]);
    expect(seen.size).toBeGreaterThan(100);
  });
  it('has no empty strings', () => {
    for (const [k, v] of Object.entries(S)) expect(typeof v === 'string' && v.trim().length > 0, k).toBe(true);
  });
  it('never uses location/tracking/live wording', () => {
    for (const [k, v] of Object.entries(S)) for (const w of FORBIDDEN) expect(v.toLowerCase().includes(w), `${k} contains "${w}"`).toBe(false);
  });
  it('says gate scan, not attendance, on parent-facing labels', () => {
    expect(S.eventIn).toBe('Entered school');
    expect(S.eventOut).toBe('Left school');
    expect(S.pushDisclaimer).toContain('Inbox');
  });
  it('has the scan and adviser strings', () => {
    for (const k of ['scanButton', 'scanTitle', 'scanHelp', 'scanCancel', 'scanDenied', 'scanPhoto', 'scanNotSlip', 'scanPhotoFailed', 'scanLoadFailed', 'activateAdviserOption', 'activateAdviserHint', 'activateAdviserDeped'])
      expect(typeof S[k], k).toBe('string');
    expect(S.activateAdviserDeped).toContain('@deped.gov.ph');
  });
  it('has the relationship change strings', () => {
    for (const k of ['relLinkedAs', 'relChange', 'relChangedFrom', 'relSheetTitle', 'relOnceNote', 'relConfirm', 'relChangeFailed', 'relAdviserWarning', 'relMovedToAdviser', 'legacyAdviserTitle', 'legacyAdviserHint', 'legacyAdviserRow', 'legacyAdviserUnnamed'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the appearance strings', () => {
    for (const k of ['themeTitle', 'themeAuto', 'themeLight', 'themeDark', 'themeGroupLabel', 'themeAutoStatusLight', 'themeAutoStatusDark', 'themeFixedLight', 'themeFixedDark', 'themeSavedHere'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the settings category strings', () => {
    for (const k of ['settingsProfile', 'settingsInstall', 'settingsMyLearners', 'settingsReportsRequests', 'settingsHelp', 'settingsPrivacyAccount', 'settingsAbout',
      'settingsLearnersEmpty', 'settingsReportsEmpty', 'reportReviewed', 'notifShortOn', 'notifShortOff', 'notifShortBlocked', 'notifShortUnsupported', 'notifShortInstall',
      'notifRowScans', 'notifRowAnnouncements', 'notifHowToInstall', 'installBody', 'installButton', 'installDone', 'installIosHeader', 'installIosStep1', 'installIosStep2',
      'installIosStep3', 'installOther', 'helpPhone', 'helpEmail', 'helpFacebook', 'helpHours', 'helpEmpty', 'aboutVersion'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the session attendance strings', () => {
    for (const k of ['sessionButton', 'sessionTitle', 'sessionClose', 'sessionAm', 'sessionPm', 'sessionMorningShift', 'sessionAfternoonShift',
      'sessionWholeDay', 'sessionNoMark', 'sessionSplitNote', 'sessionSingleNote'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the school access request strings', () => {
    for (const k of ['schoolAccessTitle', 'schoolAccessRow', 'schoolAccessRowHint', 'schoolAccessIntro', 'schoolAccessRole', 'schoolAccessSection',
      'schoolAccessChooseSection', 'schoolAccessGrade', 'schoolAccessSubmit', 'schoolAccessSent', 'schoolAccessMine', 'schoolAccessNone', 'schoolAccessWithdraw',
      'schoolAccessWithdrawn', 'schoolAccessEnded', 'requestPending', 'requestApproved', 'requestRejected', 'requestWithdrawn',
      'schoolRequestsTitle', 'schoolRequestsIntro', 'schoolRequestsEmpty', 'schoolRequestsApprove', 'schoolRequestsReject',
      'schoolRequestsReason', 'schoolRequestsConfirmReject', 'schoolRequestsCancel', 'schoolRequestsNeedsAdmin',
      'schoolRequestsApproved', 'schoolRequestsRejected', 'announcementsEmptySchool'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the join strings', () => {
    for (const k of ['joinTitle', 'joinIntro', 'joinNameLabel', 'joinNameHint', 'joinRolesLabel', 'joinFamily', 'joinFamilyHint', 'joinAdviser', 'joinAdviserHint',
      'joinActive', 'joinContinue', 'joinStep', 'joinSteps',
      'joinStepOf', 'joinOf', 'joinPreparing', 'joinPrepareFailed', 'joinSkipStep', 'adviserSlipTitle', 'adviserSlipBody', 'adviserScan', 'adviserScanTitle',
      'adviserCodeLabel', 'adviserCheck', 'adviserConfirmTitle', 'adviserConfirm', 'adviserNotMine', 'adviserNoSlip', 'adviserUseSlip', 'adviserRequestTitle',
      'adviserRequestBody', 'adviserWrongKind', 'familyWrongKind', 'adviserRequestInstead',
      'summaryTitle', 'summaryTitleNone', 'summaryLinked', 'summaryAdviser', 'summaryPending', 'summaryRetry', 'summaryContinue', 'summarySkipped',
      'addRoleRow', 'addRoleRowHint', 'addRoleRowHintParent', 'schoolRequestsRow', 'requestFulfilled', 'requestSuperseded'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the learner photo strings', () => {
    expect(S).toMatchObject({
      photosButton: 'Learner photos', photosTitle: 'Learner photos', photosHint: 'Used on temporary ID passes.',
      photoAdded: 'Photo added', photoMissing: 'No photo yet', photoAdd: 'Add photo', photoReplace: 'Replace photo', photoSave: 'Save photo',
      photoSaving: 'Saving…', photoChooseFile: 'Choose a file', photoUseCamera: 'Use camera', photoCapture: 'Capture',
      photoCameraUnavailable: 'The camera is not available. Choose a file instead.', photoBadFile: 'That file could not be opened as a picture.',
      photoCropLabel: 'Photo crop. Drag or use the arrow keys to position.', photoZoom: 'Zoom',
      photoSaveFailed: 'Could not save the photo. Check your connection and try again.',
    });
    for (const k of ['photoOpening', 'photoCameraStarting', 'photoCameraPreview', 'photoPrepareFailed', 'photoCount', 'photoCurrent', 'photosClose'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the SF2 download strings', () => {
    for (const k of ['classActions', 'sf2Button', 'sf2Title', 'sf2Hint', 'sf2Month', 'sf2Download', 'sf2Preparing', 'sf2Close', 'sf2NoLearners', 'sf2NoMonths', 'sf2Ready', 'sf2Save', 'sf2Failed', 'sf2SaveFailed'])
      expect(typeof S[k], k).toBe('string');
  });
  it('has the class tile labels', () => {
    expect(S).toMatchObject({
      tileAddLearner: 'Add learner', tilePhotos: 'Photos', tilePass: 'Temp pass', tileQr: 'QR reprint', tileSf2: 'SF2',
      tileRequests: 'Requests', requestsTileWaiting: 'waiting for approval',
    });
  });
  it('has the temporary pass request strings', () => {
    expect(S).toMatchObject({
      passRequestButton: 'Request temporary pass', passRequestTitle: 'Request temporary passes',
      passRequestHint: 'Choose learners who need a temporary ID pass. Learners without a photo can be included.',
      passRequestNoPhoto: 'No photo', passRequestLost: 'Lost', passRequestDamaged: 'Damaged',
      passRequestReplaceHint: 'Already has a pass. Why is a new one needed?', passRequestNote: 'Note (optional)', passRequestSend: 'Send request',
      passRequestSent: 'Request sent.', passRequestHistory: 'Sent requests', passRequestWaiting: 'Waiting', passRequestPrinted: 'Printed',
      passRequestDeclined: 'Declined', passRequestWithdrawn: 'Withdrawn', passRequestWithdraw: 'Withdraw', passRequestPreparing: 'Being printed',
      passRequestEmpty: 'No temporary pass requests yet.', passBlockedOfficial: 'Has an official ID', passBlockedRequested: 'Request already waiting',
      passBlockedNoLrn: 'No LRN on record', passBlockedInactive: 'Not active', passBlockedNotInClass: 'Not in this class',
    });
  });
  it('has the learner request strings', () => {
    for (const k of ['addLearnerButton', 'addLearnerTitle', 'addLearnerHint', 'learnerSectionLearner', 'learnerLrn', 'learnerLastName', 'learnerFirstName',
      'learnerMiddleName', 'learnerExt', 'learnerSex', 'learnerMale', 'learnerFemale', 'learnerChoose', 'learnerBirthdate', 'learnerEnrollType',
      'learnerSectionContact', 'learnerAddress', 'learnerGuardianName', 'learnerGuardianRelationship', 'learnerGuardianContact', 'learnerContactNumber',
      'learnerSend', 'learnerSending', 'learnerCancel', 'learnerSent', 'removeFromClass', 'removeHint', 'removeReason', 'removeNote', 'removeNoteHint',
      'removePending', 'withdrawRequest', 'learnerRequestWithdrawn', 'requestsTitle', 'requestsEmpty', 'requestsClose', 'requestsWaitingOne', 'requestsWaitingMany',
      'requestsPast', 'requestReasonLabel', 'requestSendAgain', 'learnerAddVerb', 'learnerRemoveVerb', 'learnerStatusPending', 'learnerStatusApproved',
      'learnerStatusRejected', 'learnerStatusWithdrawn'])
      expect(typeof S[k], k).toBe('string');
    expect(S.learnerSent).toBe('Sent for approval. The decision arrives in your Inbox.');
    // Both hints name every approver: an administrator, or the coordinator or Curriculum Adviser for the grade.
    expect(S.addLearnerHint).toBe('An administrator, or the coordinator or Curriculum Adviser for your grade, approves this before the learner joins your class.');
    expect(S.removeHint).toBe('stays in your class until an administrator, or the coordinator or Curriculum Adviser for your grade, approves this.');
  });
  it('calls the family role Parent/Guardian and drops Subject Teacher copy', () => {
    expect(S.joinFamily).toBe('Parent/Guardian');
    expect(S.modeFamily).toBe('Parent/Guardian');
    expect(S.addRoleRowHint).toBe('Parent/Guardian or Class Adviser');
    expect(S.schoolRequestsIntro).toBe('Class Adviser requests for your grades, from any verified email. Approving gives the teacher that role right away.');
    for (const k of ['joinSubject', 'joinSubjectHint', 'joinChooseOne', 'subjectTitle', 'subjectBody', 'subjectBodyApproval', 'subjectSubmit', 'summarySubject', 'summarySubjectOne']) {
      expect(S[k], k).toBeUndefined();
    }
    expect(Object.values(S).filter((v) => typeof v === 'string' && /Subject Teacher|Family Member/.test(v))).toEqual([]);
  });
});
