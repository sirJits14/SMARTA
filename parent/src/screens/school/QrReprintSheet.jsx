import { useEffect, useRef, useState } from 'react';
import S from '../../strings.js';
import { callable } from '../../firebase.js';
import { schoolError } from '../../lib/school.js';
import { useQrReprints } from '../../hooks/useQrReprints.js';
import { QR_REASON_LABEL, QR_STATUS_LABEL, pruneQrPicks, qrBlockerText, qrItems, qrUnchosen } from '../../lib/qrReprints.js';
import { QR_NOTE_MAX, QR_REPRINT_REASONS } from '../../../../shared/qrReprints.js';
import { Banner, Btn, Spinner } from '../../components/ui.jsx';
import Sheet from '../../components/Sheet.jsx';

export function QrReprintList({ learners, picks, note, busy, error, onToggle, onChoose, onNote, onSend, onClose }) {
  const count = qrItems(learners, picks).length;
  const unchosen = qrUnchosen(learners, picks);
  return (
    <>
      <ul className="pass-list" aria-label={S.passRequestChoose}>
        {learners.map(({ studentId, displayName, blocker }) => {
          const picked = !blocker && Object.hasOwn(picks, studentId);
          const locked = busy || Boolean(blocker);
          return (
            <li key={studentId} className="pass-row">
              <label className="pass-pick">
                <input type="checkbox" checked={picked} disabled={locked} onChange={() => onToggle(studentId)} />
                <span className="photo-row-body">
                  <span className="photo-row-name">{displayName}</span>
                  {blocker && <span className="photo-row-status">{qrBlockerText(blocker)}</span>}
                </span>
              </label>
              {!blocker && (
                <fieldset className="pass-replace" disabled={locked}>
                  <legend><span className="sr-only">{displayName}: </span>{S.qrRequestWhy}</legend>
                  {QR_REPRINT_REASONS.map((reason) => (
                    <label key={reason}>
                      <input type="radio" name={`qr-reason-${studentId}`} value={reason} disabled={locked}
                        checked={picked && picks[studentId] === reason} onChange={() => onChoose(studentId, reason)} />
                      <span>{QR_REASON_LABEL[reason]}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>
      <label className="p-field">
        <span className="p-field-label">{S.passRequestNote}</span>
        <textarea className="p-input" rows={3} maxLength={QR_NOTE_MAX} value={note} disabled={busy} onChange={(e) => onNote(e.target.value)} />
      </label>
      <div className="pass-foot">
        {error && <Banner tone="danger">{error}</Banner>}
        {unchosen > 0 && <Banner tone="warn">{(unchosen === 1 ? S.qrRequestChooseOne : S.qrRequestChooseMany).replace('{n}', unchosen)}</Banner>}
        <Btn variant="ghost" disabled={busy} onClick={onClose}>{S.requestsClose}</Btn>
        <Btn disabled={busy || unchosen > 0 || count === 0} onClick={onSend}>{busy ? S.learnerSending : `${S.passRequestSend} (${count})`}</Btn>
      </div>
    </>
  );
}

export function QrReprintHistory({ requests, busy, onWithdraw }) {
  if (requests.length === 0) return <p className="class-note">{S.qrRequestEmpty}</p>;
  return (
    <ul className="request-list" aria-label={S.passRequestHistory}>
      {requests.map((request) => (
        <li key={request.id} className="request-row">
          <div className="request-row-top">
            <span className="request-row-title">{request.displayName}</span>
            <span className={`class-chip class-chip--${request.status}`}>{QR_STATUS_LABEL[request.status]}</span>
          </div>
          <div className="request-row-detail">{[QR_REASON_LABEL[request.reason], request.note].filter(Boolean).join(' · ')}</div>
          {request.status === 'declined' && request.declineReason && <div className="request-row-reason">{S.requestReasonLabel}: {request.declineReason}</div>}
          {request.status === 'pending' && (
            <button type="button" className="class-link" disabled={busy} aria-label={`${S.passRequestWithdraw}: ${request.displayName}`}
              onClick={() => onWithdraw(request.id)}>{S.passRequestWithdraw}</button>
          )}
        </li>
      ))}
    </ul>
  );
}

// An adviser's QR reprint requests for one class (spec 2026-12-04 Part 1). Keyed by class by the caller.
export default function QrReprintSheet({ sectionId, classLabel, onClose }) {
  const { learners, requests, loading, error: loadError, refresh } = useQrReprints(sectionId);
  const [view, setView] = useState('choose');
  const [picks, setPicks] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState(null); // { message, skipped: [{ studentId, name, text }] }
  const lock = useRef(false);
  const choosing = view === 'choose';
  useEffect(() => { if (learners) setPicks((current) => pruneQrPicks(current, learners)); }, [learners]);

  const run = async (work) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setAnswer(null);
    try { setAnswer(await work()); }
    catch (e) { setError(schoolError(e)); }
    finally { lock.current = false; setBusy(false); refresh(); }
  };
  const send = () => run(async () => {
    const { data } = await callable('requestQrReprintsFn')({ sectionId, items: qrItems(learners, picks), note: note.trim() });
    setPicks({}); setNote('');
    const names = new Map(learners.map((l) => [l.studentId, l.displayName]));
    return { message: data.created.length ? S.passRequestSent : '',
      skipped: data.skipped.map(({ studentId, reason }) => ({ studentId, name: names.get(studentId) || studentId, text: qrBlockerText(reason) })) };
  });
  const withdraw = (requestId) => run(async () => {
    await callable('withdrawQrReprintFn')({ requestId });
    return { message: S.learnerRequestWithdrawn, skipped: [] };
  });
  const toggle = (studentId) => setPicks((current) => {
    const { [studentId]: choice, ...rest } = current;
    return choice === undefined ? { ...current, [studentId]: '' } : rest;
  });
  const choose = (studentId, reason) => setPicks((current) => ({ ...current, [studentId]: reason }));
  const show = (next) => { setView(next); setError(''); setAnswer(null); };

  return (
    <Sheet title={S.qrRequestTitle} hint={choosing ? `${classLabel} · ${S.qrRequestHint}` : classLabel} busy={busy} onClose={onClose}>
      <div className="class-session-switch pass-switch" role="group" aria-label={S.qrRequestTitle}>
        <button type="button" aria-pressed={choosing} disabled={busy} onClick={() => show('choose')}>{S.passRequestChoose}</button>
        <button type="button" aria-pressed={!choosing} disabled={busy} onClick={() => show('sent')}>{S.passRequestHistory}</button>
      </div>
      {answer?.message && <Banner>{answer.message}</Banner>}
      {answer?.skipped.length > 0 && (
        <div role="alert" className="p-banner p-banner--warn pass-skipped">
          <span>{S.passRequestSkipped}</span>
          <ul>{answer.skipped.map((s) => <li key={s.studentId}>{s.name}: {s.text}</li>)}</ul>
        </div>
      )}
      {!choosing && error && <Banner tone="danger">{error}</Banner>}
      {loadError && <Banner tone="danger" action={<Btn variant="ghost" onClick={refresh}>{S.passRequestRetry}</Btn>}>{loadError}</Banner>}
      {!learners && loading && <Spinner label={S.loading} />}
      {choosing && learners && (
        <QrReprintList learners={learners} picks={picks} note={note} busy={busy || loading} error={error}
          onToggle={toggle} onChoose={choose} onNote={setNote} onSend={send} onClose={onClose} />
      )}
      {!choosing && requests && <QrReprintHistory requests={requests} busy={busy} onWithdraw={withdraw} />}
      {!choosing && <Btn variant="ghost" disabled={busy} onClick={onClose} style={{ width: '100%', marginTop: 10 }}>{S.requestsClose}</Btn>}
    </Sheet>
  );
}
