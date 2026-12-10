import { useEffect, useRef, useState } from 'react';
import { signatureDataUrl } from '../../shared/principalSignature.js';
import { getPrincipalSignature, removePrincipalSignature, savePrincipalSignature } from '../data/principalSignature.js';
import { signatureFromFile } from '../lib/signatureImage.js';
import { T } from '../styles.js';
import { Btn, Card, Confirm } from './ui.jsx';

const NOTE = 'Upload this only with the principal’s permission. It prints on every temporary pass, including PDFs that advisers save.';
const STATUS = {
  loading: 'Loading the signature…',
  failed: 'Could not load the signature. Reload the page to try again.',
  none: 'No signature uploaded. Passes print with a space to sign by hand.',
  'name-changed': 'The principal’s name changed, so the old signature no longer prints. Upload the new principal’s signature.',
};

export async function readSignature(name, get = getPrincipalSignature) {
  if (!name) return { status: 'none', png: '' };
  try {
    const { status, contentBase64 } = await get(name);
    return { status, png: contentBase64 || '' };
  } catch { return { status: 'failed', png: '' }; }
}
export const signatureError = (error) => (/(?:invalid-argument|failed-precondition|permission-denied)$/.test(error?.code || '') && error.message)
  || 'The signature could not be saved. Please try again.';

// current: { status, png }; draft: a cleaned picture not saved yet; blocked: why nothing can be uploaded now.
export function SignaturePanel({ current, draft, name, title, blocked, busy, error, notice, onPick, onSave, onCancel, onRemove }) {
  const file = useRef(null);
  const png = draft || current.png;
  const message = draft ? '' : STATUS[current.status];
  const stored = current.status === 'ready' || current.status === 'name-changed';
  return (
    <Card style={{ padding: 24, maxWidth: 560, margin: '16px 0', fontFamily: T.body, color: T.ink }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 16 }}>Principal’s signature</h2>
      <p style={{ margin: '0 0 12px', fontSize: 12, color: T.inkMuted }}>{NOTE}</p>
      {message && <p role={current.status === 'failed' ? 'alert' : 'status'} style={{ margin: '0 0 12px', fontSize: 13 }}>{message}</p>}
      {png && (
        // Always on white, as it prints, in the light and dark themes.
        <div style={{ background: '#ffffff', color: '#0a0a0a', border: '1px solid var(--t-border)', borderRadius: 8, padding: 16, marginBottom: 12, textAlign: 'center' }}>
          <img src={signatureDataUrl(png)} alt={`Signature of ${name}`} style={{ display: 'block', margin: '0 auto', maxWidth: 220, maxHeight: 120 }} />
          <div style={{ fontWeight: 700 }}>{name.toUpperCase()}</div>
          <div style={{ fontSize: 12 }}>{title.toUpperCase()}</div>
        </div>
      )}
      {blocked && <p style={{ margin: '0 0 12px', fontSize: 13 }}>{blocked}</p>}
      {error && <p role="alert" className="sims-feedback">{error}</p>}
      {notice && <p role="status" style={{ margin: '0 0 12px', fontSize: 13 }}>{notice}</p>}
      <input ref={file} type="file" accept="image/png,image/jpeg" hidden onChange={onPick} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {draft ? (
          <>
            <Btn variant="ghost" disabled={!!busy} onClick={onCancel}>Cancel</Btn>
            <Btn loading={busy === 'save'} disabled={!!busy || !!blocked} onClick={onSave}>Save signature</Btn>
          </>
        ) : (
          <>
            {stored && <Btn variant="ghost" disabled={!!busy} onClick={onRemove}>Remove</Btn>}
            <Btn loading={busy === 'pick'} disabled={!!busy || !!blocked || current.status === 'loading'} onClick={() => file.current?.click()}>{stored ? 'Replace' : 'Upload'}</Btn>
          </>
        )}
      </div>
    </Card>
  );
}

// name, title: as saved in Settings. nameChanged: the name field holds an unsaved change. saves: grows with each
// completed Settings save, because the new name shows here a moment before the server has it.
export default function PrincipalSignatureCard({ name, title, nameChanged, saves }) {
  const [current, setCurrent] = useState({ status: 'loading', png: '' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState(false);
  const run = useRef(0); // work started for another name, or before leaving the page, is dropped

  useEffect(() => {
    const mine = ++run.current;
    setCurrent({ status: 'loading', png: '' }); setDraft(''); setBusy(''); setError(''); setNotice('');
    readSignature(name).then((next) => { if (mine === run.current) setCurrent(next); });
    return () => { run.current += 1; };
  }, [name, saves]);

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same file can be chosen again
    if (!file) return;
    const mine = run.current;
    setBusy('pick'); setError(''); setNotice('');
    try {
      const png = await signatureFromFile(file);
      if (mine === run.current) setDraft(png);
    } catch (failure) { if (mine === run.current) setError(failure.message); }
    finally { if (mine === run.current) setBusy(''); }
  };
  const save = async () => {
    const mine = run.current;
    setBusy('save'); setError('');
    try {
      await savePrincipalSignature(draft, name);
      if (mine !== run.current) return;
      setCurrent({ status: 'ready', png: draft }); setDraft(''); setNotice('Signature saved.');
    } catch (failure) { if (mine === run.current) setError(signatureError(failure)); }
    finally { if (mine === run.current) setBusy(''); }
  };
  // Confirm reports a failure itself and stays open.
  const remove = async () => {
    await removePrincipalSignature();
    setConfirming(false); setCurrent({ status: 'none', png: '' }); setNotice('Signature removed.');
  };
  const blocked = nameChanged ? 'Save the principal’s new name first.' : name ? '' : 'Save the principal’s name first.';

  return (
    <>
      <SignaturePanel {...{ current, draft, name, title, blocked, busy, error, notice }} onPick={pick} onSave={save}
        onCancel={() => { setDraft(''); setError(''); }} onRemove={() => { setError(''); setNotice(''); setConfirming(true); }} />
      {confirming && (
        <Confirm title="Remove the signature?" label="Remove" message="New passes will print with a space to sign by hand. Passes already printed do not change."
          onYes={remove} onNo={() => setConfirming(false)} />
      )}
    </>
  );
}
