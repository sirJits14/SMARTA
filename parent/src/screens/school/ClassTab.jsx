// The adviser's one job in the app: spot learners who came through the gate
// but aren't in class, and flag them in two taps. Earlier days belong to
// coordinators in SIMS, so past days are view-only here.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { auth, callable } from '../../firebase.js';
import { recall, remember } from '../../hooks/useDoc.js';
import { manilaDate, manilaTime, formatDateLabel } from '../../../../shared/dates.js';
import { gateTap } from '../../../../shared/learnerTap.js';
import { learnerPath, schoolError, sectionLabel } from '../../lib/school.js';
import { groupRoster, canFlag, sessionNow, hasTwoSessions, rosterSummary, runLimited, correctionInput, UNDO_REASON } from '../../lib/classSession.js';
import { orderRoster, listName } from '../../lib/learnerOrder.js';
import { tapLine, statusBadge, rowLabel } from '../../lib/lastTap.js';
import LearnerAvatar from '../../components/LearnerAvatar.jsx';
import { Banner, Btn, Inp, Sel, Spinner, EmptyState } from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import UndoToast from './UndoToast.jsx';
import ClassActions from './ClassActions.jsx';
import { sf2MonthOptions, base64ToFile, saveFile, saveWithFallback } from '../../lib/sf2.js';
import { useLearnerRequests } from '../../hooks/useLearnerRequests.js';
import { addPayload, pendingRemovalIds, pendingRequests, prefillFrom } from '../../lib/learnerRequests.js';
import { canManagePhotos, canRequestPasses } from '../../lib/studentPhoto.js';
import S from '../../strings.js';
import './ClassTab.css';

const FlagSheet = lazy(() => import('./FlagSheet.jsx'));
const Sf2Sheet = lazy(() => import('./Sf2Sheet.jsx'));
const AddLearnerSheet = lazy(() => import('./AddLearnerSheet.jsx'));
const RequestsSheet = lazy(() => import('./RequestsSheet.jsx'));
const PhotosSheet = lazy(() => import('./PhotosSheet.jsx'));
const PassRequestSheet = lazy(() => import('./PassRequestSheet.jsx'));
const QrReprintSheet = lazy(() => import('./QrReprintSheet.jsx'));
const DAY = 86400000;
// A share or download that went through; 'cancelled' and 'blocked' keep the sheet open for another try.
const saved = (outcome) => outcome === 'shared' || outcome === 'downloaded';
const rosterKey = (sectionId, date) => `roster:${auth.currentUser?.uid || ''}:${sectionId}:${date}`;

export default function ClassTab({ sections, ended, navigate }) {
  const today = manilaDate();
  const [sectionId, setSectionId] = useState(sections[0]?.id || '');
  const [date, setDate] = useState(today);
  const [pickedSession, setPickedSession] = useState(null);
  const [roster, setRoster] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [sheet, setSheet] = useState(null); // { rows, mode: 'flag' | 'restore' }
  const [saving, setSaving] = useState(false);
  const [sheetError, setSheetError] = useState('');
  const [toast, setToast] = useState(null); // { message, undo }
  const [reload, setReload] = useState(0);
  const sequence = useRef(0);
  const saveLock = useRef(false);
  const sheetOpen = useRef(false);
  const validSection = sections.some((s) => s.id === sectionId) ? sectionId : sections[0]?.id || '';
  const section = sections.find((s) => s.id === validSection);

  useEffect(() => {
    if (!validSection) return undefined;
    const request = ++sequence.current;
    setLoading(true); setError('');
    // The last roster for this section and day (this sign-in) shows while the server refreshes it.
    const key = rosterKey(validSection, date);
    setRoster((current) => (current && current.date === date && current.section?.id === validSection ? current : recall(key) || null));
    callable('getSchoolRosterFn')({ sectionId: validSection, date }).then((result) => {
      remember(key, result.data);
      if (request === sequence.current) { setRoster(result.data); setLoading(false); }
    }).catch((e) => { if (request === sequence.current) { setError(schoolError(e)); setLoading(false); } });
    return () => { ++sequence.current; };
  }, [validSection, date, reload]);

  // Coming back to the app (focus or tab visible) picks up changes made elsewhere, unless a save or sheet is in progress.
  useEffect(() => {
    const onReturn = () => { if (document.visibilityState === 'visible' && !saveLock.current && !sheetOpen.current) setReload((n) => n + 1); };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => { window.removeEventListener('focus', onReturn); document.removeEventListener('visibilitychange', onReturn); };
  }, []);

  const isToday = date === today;
  const schedule = roster?.schedule || null;
  const twoSessions = hasTwoSessions(schedule);
  const session = twoSessions ? (pickedSession || (isToday ? sessionNow(schedule, manilaTime()) : 'am')) : 'am';
  const groups = useMemo(() => groupRoster(roster?.rows || [], session), [roster, session]);
  const rows = useMemo(() => orderRoster(roster?.rows || []), [roster]);
  // Ticked learners who can still be flagged: a reload or session switch can change who that is.
  const toFlag = useMemo(() => rows.filter((r) => selected.has(r.studentId) && canFlag(r, session)), [rows, selected, session]);
  const canCorrect = Boolean(roster?.canCorrect) && !ended && isToday;
  const refresh = () => setReload((n) => n + 1);

  // SF2: pick a month in a sheet, the server builds the workbook, and the phone saves it. The prepared
  // file is kept (sf2File) so that, when the browser refuses the share because the tap was too long ago,
  // a fresh tap on Save can still open the share sheet.
  const [sf2Open, setSf2Open] = useState(false);
  const [sf2Busy, setSf2Busy] = useState(false);
  const [sf2Error, setSf2Error] = useState('');
  const [sf2File, setSf2File] = useState(null);
  const sf2Lock = useRef(false);
  // Learner photos belong to one class: the sheet shows only while that class is the one on screen.
  const [photosFor, setPhotosFor] = useState('');
  const canPhotos = canManagePhotos(roster, validSection, ended);
  const photosOpen = canPhotos && photosFor === validSection;
  // Temporary pass requests belong to one class too, and wait for that class's list to be on screen.
  const [passesFor, setPassesFor] = useState('');
  const canPasses = canRequestPasses(roster, validSection, ended);
  const passesOpen = canPasses && passesFor === validSection;
  const [qrFor, setQrFor] = useState('');
  const qrOpen = canPasses && qrFor === validSection;
  // Returning from the share sheet, file picker or camera prompt fires focus, so the roster must not reload behind a sheet.
  sheetOpen.current = Boolean(sheet) || sf2Open || photosOpen || passesOpen || qrOpen;
  const downloadSf2 = async (month) => {
    if (sf2Lock.current) return;
    sf2Lock.current = true; setSf2Busy(true); setSf2Error('');
    try {
      const { data } = await callable('exportSchoolSf2Fn')({ sectionId: validSection, month });
      const file = base64ToFile(data.contentBase64, data.filename, data.contentType);
      // The file is ready: do not keep the sheet locked while the share dialog is open (the ref lock stays until saveFile settles).
      setSf2File(file); setSf2Busy(false);
      // From here the file exists, so a failure to save it is not a failure to prepare it.
      try {
        if (saved(await saveFile(file))) setSf2Open(false);
      } catch { setSf2Error(S.sf2SaveFailed); }
    } catch (e) { setSf2Error(schoolError(e, S.sf2Failed)); }
    finally { sf2Lock.current = false; setSf2Busy(false); }
  };
  // The Save button: a fresh tap may open the share sheet; if the browser still refuses, download so the person is never stuck.
  const saveSf2 = async () => {
    if (!sf2File || sf2Lock.current) return;
    sf2Lock.current = true; setSf2Error('');
    try {
      if (saved(await saveWithFallback(sf2File))) setSf2Open(false);
    } catch { setSf2Error(S.sf2SaveFailed); }
    finally { sf2Lock.current = false; }
  };

  // Learner requests: the adviser asks and SIMS decides, so the roster changes only after approval.
  const requests = useLearnerRequests(validSection, !ended);
  const [addForm, setAddForm] = useState(null); // { initial } while the Add learner sheet is open
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestError, setRequestError] = useState('');
  const requestLock = useRef(false);
  const removalIds = useMemo(() => pendingRemovalIds(requests.requests), [requests.requests]);
  const runRequest = async (work) => {
    if (requestLock.current) return false;
    requestLock.current = true; setRequestBusy(true); setRequestError('');
    try { await work(); return true; }
    catch (e) { setRequestError(schoolError(e)); return false; }
    // Refresh after a failure too: "already decided" means the list on screen is stale.
    finally { requestLock.current = false; setRequestBusy(false); requests.refresh(); }
  };
  const submitAdd = async (form) => {
    if (await runRequest(() => callable('requestLearnerAddFn')(addPayload(validSection, form)))) {
      setAddForm(null);
      setToast({ id: Date.now(), message: S.learnerSent, undo: null });
    }
  };
  const withdrawRequest = async (requestId) => {
    if (await runRequest(() => callable('withdrawLearnerRequestFn')({ requestId }))) setToast({ id: Date.now(), message: S.learnerRequestWithdrawn, undo: null });
  };

  useEffect(() => { import('./FlagSheet.jsx').catch(() => {}); }, []);
  useEffect(() => { import('./Sf2Sheet.jsx').catch(() => {}); }, []);
  useEffect(() => { import('./AddLearnerSheet.jsx').catch(() => {}); }, []);
  useEffect(() => { import('./RequestsSheet.jsx').catch(() => {}); }, []);
  useEffect(() => { if (canPhotos) import('./PhotosSheet.jsx').catch(() => {}); }, [canPhotos]);
  useEffect(() => { if (canPasses) import('./PassRequestSheet.jsx').catch(() => {}); }, [canPasses]);
  useEffect(() => { if (canPasses) import('./QrReprintSheet.jsx').catch(() => {}); }, [canPasses]);
  useEffect(() => {
    if (!canCorrect || !groups.inSchool.length) { setSelecting(false); setSelected(new Set()); }
  }, [validSection, date, canCorrect, groups.inSchool.length]);

  const save = useCallback(async (rows, absent, reason) => {
    const results = await runLimited(rows, 3, (row) => callable('setSessionAbsenceFn')(
      correctionInput({ sectionId: validSection, date, session, row, absent, reason, operationId: crypto.randomUUID() }),
    ).then((result) => ({ row, revision: result.data.revision })));
    return { done: results.filter((r) => r.ok).map((r) => r.value), failures: results.filter((r) => !r.ok).map((r) => r.error) };
  }, [validSection, date, session]);

  const undo = useCallback(async (done) => {
    setToast(null);
    const { failures } = await save(done.map(({ row, revision }) => ({ ...row, revision })), false, UNDO_REASON);
    setToast({ id: Date.now(), message: failures.length ? schoolError(failures[0]) : 'Flag undone. Families were not notified.', undo: null });
    refresh();
  }, [save]);

  const confirm = async (reason) => {
    if (!sheet || saveLock.current) return;
    saveLock.current = true;
    setSaving(true); setSheetError('');
    const absent = sheet.mode === 'flag';
    let outcome;
    try { outcome = await save(sheet.rows, absent, reason); }
    finally { saveLock.current = false; setSaving(false); }
    const { done, failures } = outcome;
    // Nothing saved (often a stale revision): close, explain, and reload fresh rows.
    if (!done.length) { setSheet(null); setToast({ id: Date.now(), message: schoolError(failures[0]), undo: null }); refresh(); return; }
    setSheet(null); setSelecting(false); setSelected(new Set());
    const count = done.length === 1 ? (absent ? 'Flagged' : 'Restored') : `${done.length} ${absent ? 'flagged' : 'restored'}`;
    setToast({ id: Date.now(), message: failures.length ? `${count} · ${failures.length} not saved. Try those again.` : count, undo: absent ? () => undo(done) : null });
    refresh();
  };

  const pick = (row, mode) => {
    if (selecting && mode === 'flag') {
      setSelected((current) => { const next = new Set(current); if (next.has(row.studentId)) next.delete(row.studentId); else next.add(row.studentId); return next; });
      return;
    }
    setSheetError(''); setSheet({ rows: [row], mode });
  };

  const open = (row) => navigate(learnerPath(validSection, row.studentId));

  if (!validSection) return <EmptyState title="No advisory class yet" hint="An administrator assigns your class in SIMS." />;
  return (
    <div className="class-tab">
      {sections.length > 1 && (
        <Sel aria-label="Class" value={validSection} onChange={(e) => { setSectionId(e.target.value); setPickedSession(null); }} style={{ marginBottom: 12 }}>
          {sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
        </Sel>
      )}
      <section className="class-summary card" aria-labelledby="class-session">
        <div className="class-summary-top">
          <h2 id="class-session">{session.toUpperCase()} · {isToday ? 'Today' : formatDateLabel(date)}</h2>
          {twoSessions && (
            <div className="class-session-switch" role="group" aria-label="Session">
              {['am', 'pm'].map((key) => <button key={key} type="button" aria-pressed={session === key} onClick={() => setPickedSession(key)}>{key.toUpperCase()}</button>)}
            </div>
          )}
        </div>
        {roster && <p className="class-summary-line">{rosterSummary(groups)}</p>}
        <div className="class-summary-actions">
          {canCorrect && groups.inSchool.length > 0 && (
            <button type="button" className="class-link" aria-pressed={selecting} onClick={() => { setSelecting((v) => !v); setSelected(new Set()); }}>{selecting ? 'Cancel selection' : 'Select'}</button>
          )}
          <button type="button" className="class-link" onClick={() => { setDate(isToday ? manilaDate(new Date(Date.now() - DAY)) : today); setPickedSession(null); setSelecting(false); }}>
            {isToday ? 'Past days' : 'Back to today'}
          </button>
          {!isToday && <Inp type="date" aria-label="School day" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 'auto', minHeight: 44 }} />}
        </div>
      </section>
      <ClassActions onAddLearner={ended ? undefined : () => { setRequestError(''); setAddForm({ initial: null }); }}
        onPhotos={canPhotos ? () => setPhotosFor(validSection) : undefined}
        onPassRequest={canPasses ? () => setPassesFor(validSection) : undefined}
        onQrReprint={canPasses ? () => setQrFor(validSection) : undefined}
        onSf2={ended ? undefined : () => { setSf2Error(''); setSf2File(null); setSf2Open(true); }} sf2Hint={roster && !roster.rows?.length ? S.sf2NoLearners : ''}
        requestTotal={(requests.requests || []).length} requestWaiting={pendingRequests(requests.requests).length}
        onOpenRequests={() => { setRequestError(''); setRequestsOpen(true); }} />
      {error && <Banner tone="danger" action={<Btn variant="ghost" onClick={refresh}>Try again</Btn>}>{error}</Banner>}
      {loading && !roster && <Spinner label="Loading your class" />}
      {roster && !isToday && <p className="class-note">Past days are view-only. Your coordinator corrects earlier days in SIMS.</p>}
      {roster && ended && <p className="class-note">This school year has ended. Attendance is view-only.</p>}
      {roster && (
        <>
          {(canCorrect || !groups.inSchool.length) && (
            <p className="class-note">{!groups.inSchool.length ? S.classHintNoEntry : selecting ? S.classHintSelect : S.classHintFlag}</p>
          )}
          {rows.length > 0 && (
            <ul className="learner-list class-list" aria-label={S.classLearnersLabel}>
              {rows.map((row) => (
                <ClassRow key={row.studentId} row={row} session={session} date={date} todayDate={today}
                  selecting={selecting} checked={selected.has(row.studentId)} removalPending={removalIds.has(row.studentId)}
                  onPick={canCorrect ? (mode) => pick(row, mode) : null} onOpen={() => open(row)} />
              ))}
            </ul>
          )}
        </>
      )}
      {selecting && (
        <div className="class-select-bar" role="region" aria-label="Selected learners">
          <span>{toFlag.length} selected</span>
          <Btn disabled={!toFlag.length} onClick={() => { setSheetError(''); setSheet({ rows: toFlag, mode: 'flag' }); }}>Flag</Btn>
        </div>
      )}
      {sheet && (
        <Suspense fallback={null}>
          <FlagSheet rows={sheet.rows} session={session} mode={sheet.mode} busy={saving} error={sheetError} onConfirm={confirm} onClose={() => { if (!saving) setSheet(null); }} />
        </Suspense>
      )}
      {sf2Open && (
        <Suspense fallback={null}>
          <Sf2Sheet sectionLabel={sectionLabel(section)} months={sf2MonthOptions(section?.schoolYear, today)} busy={sf2Busy} error={sf2Error}
            file={sf2File} onDownload={downloadSf2} onSave={saveSf2} onMonthChange={() => { setSf2File(null); setSf2Error(''); }} onClose={() => setSf2Open(false)} />
        </Suspense>
      )}
      {photosOpen && (
        <Suspense fallback={null}>
          <PhotosSheet rows={roster.rows || []} onSaved={refresh} onClose={() => setPhotosFor('')} />
        </Suspense>
      )}
      {passesOpen && (
        <Suspense fallback={null}>
          <PassRequestSheet key={validSection} sectionId={validSection} classLabel={sectionLabel(section)} onClose={() => setPassesFor('')} />
        </Suspense>
      )}
      {qrOpen && (
        <Suspense fallback={null}>
          <QrReprintSheet key={validSection} sectionId={validSection} classLabel={sectionLabel(section)} onClose={() => setQrFor('')} />
        </Suspense>
      )}
      {addForm && (
        <Suspense fallback={null}>
          <AddLearnerSheet classLabel={sectionLabel(section)} initial={addForm.initial} busy={requestBusy} error={requestError}
            onSubmit={submitAdd} onClose={() => setAddForm(null)} />
        </Suspense>
      )}
      {requestsOpen && requests.requests && (
        <Suspense fallback={null}>
          <RequestsSheet requests={requests.requests} busy={requestBusy} error={requestError || requests.error}
            onWithdraw={withdrawRequest} onClose={() => setRequestsOpen(false)}
            onSendAgain={(request) => { setRequestsOpen(false); setRequestError(''); setAddForm({ initial: prefillFrom(request) }); }} />
        </Suspense>
      )}
      {toast && <UndoToast key={toast.id} message={toast.message} onUndo={toast.undo} onDone={() => setToast(null)} />}
    </div>
  );
}

// One learner on the adviser's list: formal name, the latest kiosk tap (today) or that day's last gate time
// (past days), the session's badge, and a trailing Flag or Restore.
export function ClassRow({ row, session, date, todayDate, selecting, checked, onPick, onOpen, removalPending = false }) {
  const isToday = date === todayDate;
  const tap = isToday && row.lastTap !== undefined ? row.lastTap : gateTap(row.gate, date);
  const line = tapLine(tap, date, isToday ? {} : { none: S.tapNoneThatDay });
  const inSchool = isToday && line.inSchool;
  const badge = statusBadge(row, session);
  const name = listName(row);
  const action = !onPick ? null : row[session]?.overrideActive ? 'restore' : canFlag(row, session) ? 'flag' : null;
  const actionLabel = action === 'restore' ? S.classRestoreAction : S.classFlagAction;
  const pickable = selecting && action === 'flag';
  const body = (
    <>
      {inSchool && <span className="learner-row-dot" aria-hidden="true" />}
      {pickable
        ? <span className={`class-check${checked ? ' class-check--on' : ''}`} aria-hidden="true">{checked && <Icon name="check" size={18} strokeWidth={2.6} />}</span>
        : <LearnerAvatar name={row.displayName} studentId={row.studentId} version={row.photoUpdatedAt} />}
      <span className="learner-row-body">
        <span className="learner-row-top">
          <span className="learner-row-name">{name}</span>
          {removalPending && <span className="class-chip">{S.removePending}</span>}
          {line.when && <span className="learner-row-time">{line.when}</span>}
          {!selecting && <span className="learner-row-chevron" aria-hidden="true"><Icon name="chevron" size={16} /></span>}
        </span>
        <span className="class-row-sub">
          <span className="learner-row-preview">{line.text}</span>
          {badge && <span className={`class-chip${badge.tone === 'alert' ? ' class-chip--alert' : ''}`}>{badge.label}</span>}
        </span>
      </span>
    </>
  );
  const label = rowLabel({ name, line, inSchool, badge, extra: removalPending ? [S.removePending] : [] });
  // Selecting: only learners who can be flagged toggle; the rest are dimmed and inert.
  if (selecting) {
    if (pickable) return <li><button type="button" className="learner-row" aria-pressed={checked} aria-label={label} onClick={() => onPick('flag')}>{body}</button></li>;
    return <li><div className="learner-row class-row--dim">{body}</div></li>;
  }
  return (
    <li className="class-row">
      <button type="button" className="learner-row" aria-label={label} onClick={onOpen}>{body}</button>
      {action && <button type="button" className="class-link class-row-flag" onClick={() => onPick(action)} aria-label={`${actionLabel} ${name}`}>{actionLabel}</button>}
    </li>
  );
}
