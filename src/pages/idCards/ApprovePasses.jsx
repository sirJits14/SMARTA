import { useRef, useState } from 'react';
import { Btn, Confirm } from '../../components/ui.jsx';
import { approveTempPassRequests } from '../../data/tempPasses.js';
import { skipReasonText } from '../../lib/tempPass.js';

// Names are taken before the call, because the list reloads afterwards.
export async function approveSelected(selected, nameOf, approve = approveTempPassRequests) {
  const names = new Map(selected.map((r) => [r.id, nameOf(r)]));
  const { approved, skipped } = await approve(selected.map((r) => r.id));
  const n = approved.length;
  return {
    message: n === 0 ? '' : n === 1 ? '1 pass approved. The adviser was notified.' : `${n} passes approved. Their advisers were notified.`,
    notApproved: skipped.map(({ requestId, reason }) => ({ id: requestId, text: `Not approved: ${names.get(requestId) ?? 'A learner'} — ${skipReasonText(reason)}` })),
  };
}

const serverMessage = (error) => (error?.code === 'functions/failed-precondition' || error?.code === 'functions/permission-denied' ? error.message : '')
  || 'The passes could not be approved. Please try again.';

// The To approve controls (spec 2026-12-10, tabs 2026-12-12): Select all and Approve for requests that
// advisers print themselves. Office printing lives in To print, so one click never does both.
export default function ApprovePasses({ selected, total, allSelected, disabled, canApprove, nameOf, onToggleAll, onDone }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const lost = selected.filter((r) => r.reason === 'lost').length;
  const run = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setResult(null); setError('');
    try { setResult(await approveSelected(selected, nameOf)); }
    catch (failure) { setError(serverMessage(failure)); }
    finally { lock.current = false; setBusy(false); onDone(); }
  };
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Btn variant="ghost" disabled={disabled || busy || total === 0} onClick={onToggleAll}>{allSelected ? 'Clear selection' : 'Select all'}</Btn>
        <Btn loading={busy} disabled={disabled || !canApprove || selected.length === 0} onClick={() => (lost ? setConfirming(true) : run())}>{`Approve (${selected.length})`}</Btn>
      </div>
      {error && <p role="alert" className="sims-feedback">{error}</p>}
      {result?.message && <p role="status" style={{ margin: '8px 0 0', fontSize: 13 }}>{result.message}</p>}
      {result?.notApproved.length > 0 && (
        <ul role="alert" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, fontSize: 13 }}>
          {result.notApproved.map(({ id, text }) => <li key={id} style={{ padding: '2px 0' }}>{text}</li>)}
        </ul>
      )}
      {confirming && (
        <Confirm title="Approve lost passes?" label="Approve" danger={false}
          message={`${lost === 1 ? 'One selected pass was' : `${lost} selected passes were`} reported lost. The old QR stops working as soon as you approve.`}
          onYes={() => { setConfirming(false); run(); }} onNo={() => setConfirming(false)} />
      )}
    </div>
  );
}
