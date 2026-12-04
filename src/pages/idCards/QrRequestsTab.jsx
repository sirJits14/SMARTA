import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Btn, Card, EmptyState, Field, Modal } from '../../components/ui.jsx';
import { approveQrReprint, declineQrReprint, listQrReprintRequests } from '../../data/qrReprints.js';
import { QR_DECLINE_MAX } from '../../../shared/qrReprints.js';
import { S, T } from '../../styles.js';

// Adviser requests to reprint official QR cards (spec 2026-12-04 Part 1). Approving adds the learner to
// the Saved batch; printing the batch closes the request and tells the adviser.
const REASON = { lost: 'Lost', damaged: 'Damaged' };
const BLOCKER_TEXT = {
  'not-in-class': 'No longer enrolled in the requested class', inactive: 'Learner is not active', 'no-lrn': 'No LRN on record',
  'not-printed': 'Card not printed for the current LRN',
};
const FILTERS = [['pending', 'Waiting'], ['approved', 'Approved'], ['printed', 'Printed'], ['declined', 'Declined']];
const EMPTY = {
  pending: ['No requests waiting', 'QR reprint requests from class advisers appear here.'],
  approved: ['No approved requests', 'Approved requests wait here until their cards are printed.'],
  printed: ['No printed requests yet', 'Requests closed by printing this school year appear here.'],
  declined: ['No declined requests', 'Requests declined this school year appear here.'],
};
const message = (error, fallback) => (String(error?.code ?? '').startsWith('functions/') && error.code !== 'functions/internal' && error.message ? error.message : fallback);

export function QrRequestTable({ rows, filter, busy, onApprove, onDecline }) {
  const open = filter === 'pending' || filter === 'approved';
  return (
    <div className="sims-table-scroll" role="region" aria-label="QR requests" tabIndex={0}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={S.thead}>
          <th style={S.th}>Name</th><th style={S.th}>LRN</th><th style={S.th}>Section</th><th style={S.th}>Reason</th>
          <th style={S.th}>Requested</th><th style={S.th}>{filter === 'declined' ? 'Decline reason' : 'Note'}</th>
          {open && <th style={S.th}><span className="sims-sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            <td style={S.tdStrong}>
              {r.displayName}
              {open && (r.blocker || filter === 'approved') && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontWeight: 400 }}>
                  {r.blocker && <Badge tone="warning">Decline suggested</Badge>}
                  {r.blocker && <span style={{ color: T.inkMuted }}>{BLOCKER_TEXT[r.blocker] ?? 'Can no longer be met'}</span>}
                  {!r.blocker && filter === 'approved' && (r.inBatch ? <Badge tone="info">In saved batch</Badge> : <Badge tone="warning">Not in batch</Badge>)}
                </div>
              )}
            </td>
            <td style={{ ...S.td, ...T.num }}>{r.lrn || '—'}</td>
            <td style={S.td}>{`Grade ${r.gradeLevel} - ${r.sectionName || '—'}`}</td>
            <td style={S.td}>{REASON[r.reason] ?? '—'}</td>
            <td style={S.td}>
              {r.requestedByName || '—'}
              {r.createdAt && <div style={{ color: T.inkMuted }}>{new Date(r.createdAt).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })}</div>}
            </td>
            <td style={{ ...S.td, minWidth: 180, maxWidth: 320, overflowWrap: 'break-word' }}>{(filter === 'declined' ? r.declineReason : r.note) || '—'}</td>
            {open && <td style={S.tdActions}>
              {!r.blocker && filter === 'pending' && <Btn disabled={busy} onClick={() => onApprove(r)}>Approve</Btn>}
              {!r.blocker && filter === 'approved' && !r.inBatch && <Btn variant="ghost" disabled={busy} onClick={() => onApprove(r)}>Add to batch again</Btn>}
              <Btn variant="ghost-danger" aria-label={`Decline the request for ${r.displayName}`} disabled={busy} onClick={() => onDecline(r)}>Decline</Btn>
            </td>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function DeclineDialog({ request, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!reason.trim()) { setError('Tell the adviser why the request is declined.'); return; }
    setBusy(true); setError('');
    try { await declineQrReprint(request.id, reason.trim()); onDone('Request declined. The adviser was notified.'); }
    catch (failure) { setError(message(failure, 'The request could not be declined. Please try again.')); setBusy(false); }
  };
  return (
    <Modal title="Decline request?" onClose={onClose} dismissible={!busy}>
      <form onSubmit={submit} noValidate>
        <p className="sims-dialog-body">{`QR reprint for ${request.displayName}. The adviser sees this reason in the Parent App.`}</p>
        <Field label="Reason" error={error || undefined}>
          <textarea className="sims-input" rows={3} maxLength={QR_DECLINE_MAX} required value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <div className="sims-dialog-actions">
          <Btn type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant="danger" loading={busy}>Decline</Btn>
        </div>
      </form>
    </Modal>
  );
}

export default function QrRequestsTab() {
  const [filter, setFilter] = useState('pending');
  const [state, setState] = useState({ rows: [], truncated: false, loading: true, error: null });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [declining, setDeclining] = useState(null);
  const ticket = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++ticket.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const result = await listQrReprintRequests(filter);
      if (mine === ticket.current) setState({ rows: result?.requests ?? [], truncated: !!result?.truncated, loading: false, error: null });
    } catch (error) { if (mine === ticket.current) setState((s) => ({ ...s, loading: false, error })); }
  }, [filter]);
  useEffect(() => { setState({ rows: [], truncated: false, loading: true, error: null }); reload(); }, [reload]);

  const approve = async (r) => {
    setBusy(true); setNotice('');
    try { await approveQrReprint(r.id); setNotice(`${r.displayName} was added to the Saved batch.`); }
    catch (failure) { setNotice(message(failure, 'The request could not be approved. Please try again.')); }
    finally { setBusy(false); reload(); }
  };

  return (
    <div style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>
          Approved requests go to the Saved batch. Printing the batch closes them and tells the adviser the card is ready.
        </p>
        {notice && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{notice}</p>}
        <div role="group" aria-label="Show requests" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FILTERS.map(([key, label]) => (
            <Btn key={key} variant={filter === key ? 'solid' : 'ghost'} aria-pressed={filter === key} disabled={busy}
              onClick={() => { setFilter(key); setNotice(''); }}>{label}</Btn>
          ))}
        </div>
        {state.truncated && <p style={{ margin: '10px 0 0', fontSize: 13, color: T.inkMuted }}>Only the first 200 requests are shown.</p>}
      </Card>
      {state.error ? (
        <Card style={{ padding: 20 }}>
          <p role="alert" className="sims-feedback">Could not load the requests. Please try again.</p>
          <Btn onClick={reload}>Try again</Btn>
        </Card>
      ) : state.loading && state.rows.length === 0 ? (
        <div className="sims-loading" role="status"><span className="sims-sr-only">Loading requests…</span>
          <div className="sims-skeleton" aria-hidden="true"><span /><span /><span /></div></div>
      ) : state.rows.length === 0 ? (
        <Card style={{ padding: 20 }}><EmptyState title={EMPTY[filter][0]} hint={EMPTY[filter][1]} /></Card>
      ) : (
        <Card><QrRequestTable rows={state.rows} filter={filter} busy={busy} onApprove={approve} onDecline={(r) => { setNotice(''); setDeclining(r); }} /></Card>
      )}
      {declining && (
        <DeclineDialog request={declining} onClose={() => setDeclining(null)}
          onDone={(text) => { setDeclining(null); setNotice(text); reload(); }} />
      )}
    </div>
  );
}
