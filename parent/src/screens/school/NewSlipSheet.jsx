import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import S from '../../strings.js';
import { callable } from '../../firebase.js';
import { schoolError } from '../../lib/school.js';
import { saveWithFallback } from '../../lib/sf2.js';
import { canvasFile, slipCanvas, slipFileName } from '../../lib/slipImage.js';
import { SLIP_REASONS, SLIP_REASON_MAX, formatCodeForPrint, slipReasonText } from '../../../../shared/activationSlip.js';
import { Banner, Btn } from '../../components/ui.jsx';
import Sheet from '../../components/Sheet.jsx';

export const SLIP_PRINTING = 'slip-printing';
const PAGE_RULE = '@page { size: A4 portrait; margin: 8mm; }';

// While the slip print portal is mounted, <html> carries slip-printing (ClassTab.css hides everything
// else for print only then) and an @page rule is added, since @page cannot be scoped by a class. Both
// go when the portal unmounts, so printing any other Parent page afterwards is untouched.
export function startSlipPrinting(doc) {
  const root = doc.documentElement;
  const style = doc.createElement('style');
  style.textContent = PAGE_RULE;
  doc.head.appendChild(style);
  root.classList.add(SLIP_PRINTING);
  return () => { root.classList.remove(SLIP_PRINTING); style.remove(); };
}

// Closing before the slip is saved or printed would lose the one-time code, so ask first.
export const closeNeedsConfirm = (slip, kept) => Boolean(slip) && !kept;

// Step one: the warning and the reason. Kept apart from the portal so it renders on its own in tests.
export function SlipReasonForm({ displayName, choice, other, busy, error, onChoice, onOther, onMake, onClose }) {
  const ready = Boolean(slipReasonText(choice, other));
  return (
    <>
      <Banner tone="warn">{S.newSlipWarning.replace('{name}', displayName)}</Banner>
      <fieldset className="slip-reasons" disabled={busy}>
        <legend>{S.newSlipReason}</legend>
        {SLIP_REASONS.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="slip-reason" value={value} checked={choice === value} onChange={() => onChoice(value)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {choice === 'other' && (
        <label className="p-field">
          <span className="p-field-label">{S.newSlipOther}</span>
          <input className="p-input" maxLength={SLIP_REASON_MAX - 'Other: '.length} value={other} disabled={busy} onChange={(e) => onOther(e.target.value)} />
        </label>
      )}
      {error && <Banner tone="danger">{error}</Banner>}
      <div className="pass-foot">
        <Btn variant="ghost" disabled={busy} onClick={onClose}>{S.requestsClose}</Btn>
        <Btn disabled={busy || !ready} onClick={onMake}>{busy ? S.newSlipMaking : S.newSlipMake}</Btn>
      </div>
    </>
  );
}

// Step two: the new slip. The code is always shown in text, so a failed image never loses it.
export function SlipResult({ slip, image, busy, message, imageError, onSave, onPrint, onClose }) {
  return (
    <>
      <Banner>{S.newSlipReady}</Banner>
      <p className="slip-code-text" aria-label="Activation code">{formatCodeForPrint(slip.code)}</p>
      {image && <img className="slip-preview" src={image} alt={`Activation slip for ${slip.name}`} />}
      {imageError && <Banner tone="warn">{S.newSlipImageFailed}</Banner>}
      <Banner tone="warn">{S.newSlipOnce}</Banner>
      {message && <p className="class-note" role="status">{message}</p>}
      <div className="pass-foot">
        {image && <Btn variant="ghost" disabled={busy} onClick={onSave}>{S.newSlipSave}</Btn>}
        {image && <Btn variant="ghost" disabled={busy} onClick={onPrint}>{S.newSlipPrint}</Btn>}
        <Btn disabled={busy} onClick={onClose}>{S.newSlipDone}</Btn>
      </div>
    </>
  );
}

// Shown in place of the slip when the adviser tries to leave before saving or printing it.
export function SlipCloseConfirm({ onKeep, onClose }) {
  return (
    <>
      <Banner tone="warn">{S.newSlipCloseWarning}</Banner>
      <div className="pass-foot">
        <Btn variant="ghost" onClick={onKeep}>{S.newSlipKeepOpen}</Btn>
        <Btn onClick={onClose}>{S.newSlipCloseAnyway}</Btn>
      </div>
    </>
  );
}

// A class adviser makes a new parent activation slip for one learner (spec 2026-12-04 Part 2). No
// approval: the server revokes the old slip and returns the new code once.
export default function NewSlipSheet({ studentId, displayName, onClose }) {
  const [choice, setChoice] = useState('');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [slip, setSlip] = useState(null);
  const [image, setImage] = useState('');
  const [imageError, setImageError] = useState(false);
  const [message, setMessage] = useState('');
  const canvas = useRef(null);
  const lock = useRef(false);
  const [kept, setKept] = useState(false); // saved or printed: the code no longer needs a warning to close
  const [confirming, setConfirming] = useState(false);
  useEffect(() => (image ? startSlipPrinting(document) : undefined), [Boolean(image)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Done, Escape and a tap outside all come here. While confirming, they mean Keep open.
  const requestClose = () => {
    if (confirming) { setConfirming(false); return; }
    if (closeNeedsConfirm(slip, kept)) setConfirming(true); else onClose();
  };

  const make = async () => {
    const reason = slipReasonText(choice, other);
    if (!reason || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const { data } = await callable('reissueClassActivationCodeFn')({ studentId, reason });
      setSlip(data.slip);
      try {
        canvas.current = await slipCanvas(data.slip, window.location.origin);
        setImage(canvas.current.toDataURL('image/png'));
      } catch { setImageError(true); }
    } catch (e) { setError(schoolError(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  const save = async () => {
    if (!canvas.current || lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const outcome = await saveWithFallback(await canvasFile(canvas.current, slipFileName(slip)));
      if (outcome === 'shared' || outcome === 'downloaded') { setMessage(S.newSlipSaved); setKept(true); }
    } catch { setMessage(S.newSlipImageFailed); }
    finally { lock.current = false; setBusy(false); }
  };

  const print = () => { setKept(true); window.print(); };

  return (
    <Sheet title={S.newSlipTitle} hint={displayName} busy={busy} onClose={requestClose}>
      {slip && confirming
        ? <SlipCloseConfirm onKeep={() => setConfirming(false)} onClose={onClose} />
        : slip
        ? <SlipResult slip={slip} image={image} busy={busy} message={message} imageError={imageError} onSave={save} onPrint={print} onClose={requestClose} />
        : <SlipReasonForm displayName={displayName} choice={choice} other={other} busy={busy} error={error}
          onChoice={setChoice} onOther={setOther} onMake={make} onClose={onClose} />}
      {image && createPortal(<div className="slip-print-root"><img src={image} alt="" /></div>, document.body)}
    </Sheet>
  );
}
