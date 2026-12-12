import { useMemo, useState } from 'react';
import { Badge, Btn, Card, Field, Modal } from '../../components/ui.jsx';
import { approveQrReprint, declineQrReprint, listQrReprintRequests } from '../../data/qrReprints.js';
import { QR_DECLINE_MAX } from '../../../shared/qrReprints.js';
import { S, T } from '../../styles.js';
import { RequestListState, TruncatedNote, requestDate } from './RequestParts.jsx';
import { useRequestList } from './useRequestList.js';

// Official QR ID › Reprint requests (spec 2026-12-04 Part 1; tabs 2026-12-12). Adding a request to the
// Saved batch approves it; printing the batch closes the request and tells the adviser.
const REASON = { lost: 'Lost', damaged: 'Damaged' };
const BLOCKER_TEXT = {
  'not-in-class': 'No longer enrolled in the requested class', inactive: 'Learner is not active', 'no-lrn': 'No LRN on record',
  'not-printed': 'Card not printed for the current LRN',
};
export const qrMessage = (error, fallback) => (String(error?.code ?? '').startsWith('functions/') && error.code !== 'functions/internal' && error.message ? error.message : fallback);

// Approved requests that still need someone: out of the Saved batch, or no longer possible.
export const needsAction = (rows) => rows.filter((r) => !r.inBatch || r.blocker);

// Adds each selected request to the Saved batch in turn; one failing does not stop the rest.
// Names are taken first, because the list reloads afterwards.
export async function addSelectedToBatch(selected, nameOf, approve = approveQrReprint) {
  const names = new Map(selected.map((r) => [r.id, nameOf(r)]));
  let added = 0;
  const notAdded = [];
  for (const r of selected) {
    try {
      await approve(r.id);
      added += 1;
    } catch (failure) {
      notAdded.push({ id: r.id, text: `Not added: ${names.get(r.id)} — ${qrMessage(failure, 'please try again')}` });
    }
  }
  return { message: added === 0 ? '' : `${added} added to the Saved batch.`, notAdded };
}

// filter: the requests' status. readOnly: history, with no tick boxes, actions or suggestions.
// tick: { checked(r), onToggle(id) } for waiting rows.
export function QrRequestTable({ rows, filter, busy, readOnly = false, tick = null, onApprove, onDecline, label = 'QR requests' }) {
  const open = filter === 'pending' || filter === 'approved';
  const actions = !readOnly && open;
  const ticking = !readOnly && filter === 'pending' && !!tick;
  return (
    <div className="sims-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={S.thead}>
          {ticking && <th style={{ ...S.th, width: 1 }}><span className="sims-sr-only">Select</span></th>}
          <th style={S.th}>Name</th><th style={S.th}>LRN</th><th style={S.th}>Section</th><th style={S.th}>Reason</th>
          <th style={S.th}>Requested</th><th style={S.th}>{filter === 'declined' ? 'Decline reason' : 'Note'}</th>
          {actions && <th style={S.th}><span className="sims-sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{rows.map((r) => {
          const blocked = !readOnly && open && !!r.blocker;
          const batchLabel = filter === 'approved' && !blocked;
          return (
            <tr key={r.id}>
              {ticking && <td style={S.td}>
                <input type="checkbox" aria-label={`Select ${r.displayName}`} checked={tick.checked(r)}
                  disabled={blocked || busy} onChange={() => tick.onToggle(r.id)} />
              </td>}
              <td style={S.tdStrong}>
                {r.displayName}
                {(blocked || batchLabel) && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontWeight: 400 }}>
                    {blocked && <Badge tone="warning">Decline suggested</Badge>}
                    {blocked && <span style={{ color: T.inkMuted }}>{BLOCKER_TEXT[r.blocker] ?? 'Can no longer be met'}</span>}
                    {batchLabel && (r.inBatch ? <Badge tone="info">In saved batch</Badge> : <Badge tone="warning">Not in batch</Badge>)}
                  </div>
                )}
              </td>
              <td style={{ ...S.td, ...T.num }}>{r.lrn || '—'}</td>
              <td style={S.td}>{`Grade ${r.gradeLevel} - ${r.sectionName || '—'}`}</td>
              <td style={S.td}>{REASON[r.reason] ?? '—'}</td>
              <td style={S.td}>
                {r.requestedByName || '—'}
                {r.createdAt && <div style={{ color: T.inkMuted }}>{requestDate(r.createdAt)}</div>}
              </td>
              <td style={{ ...S.td, minWidth: 180, maxWidth: 320, overflowWrap: 'break-word' }}>{(filter === 'declined' ? r.declineReason : r.note) || '—'}</td>
              {actions && <td style={S.tdActions}>
                {filter === 'approved' && !r.blocker && !r.inBatch && <Btn variant="ghost" disabled={busy} onClick={() => onApprove(r)}>Add to batch again</Btn>}
                <Btn variant="ghost-danger" aria-label={`Decline the request for ${r.displayName}`} disabled={busy} onClick={() => onDecline(r)}>Decline</Btn>
              </td>}
            </tr>
          );
        })}</tbody>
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
    catch (failure) { setError(qrMessage(failure, 'The request could not be declined. Please try again.')); setBusy(false); }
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

// pending: the waiting list IDCardsPage keeps for the tab count (administrators only); onChanged reloads it.
export default function QrRequestsTab({ pending, onChanged }) {
  const approved = useRequestList(listQrReprintRequests, 'approved');
  const attention = useMemo(() => needsAction(approved.requests), [approved.requests]);
  const rows = pending.requests;
  const tickable = useMemo(() => rows.filter((r) => !r.blocker), [rows]);
  const [picked, setPicked] = useState(() => new Set());
  // Derived from the live list, so a request handled elsewhere drops out of the selection.
  const selected = useMemo(() => tickable.filter((r) => picked.has(r.id)), [tickable, picked]);
  const allSelected = tickable.length > 0 && selected.length === tickable.length;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [notAdded, setNotAdded] = useState([]);
  const [declining, setDeclining] = useState(null);

  const reloadAll = () => { onChanged?.(); approved.reload(); };
  const clearMessages = () => { setNotice(''); setNotAdded([]); };
  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const decline = (r) => { clearMessages(); setDeclining(r); };
  const addSelected = async () => {
    if (busy) return;
    setBusy(true); clearMessages();
    try {
      const result = await addSelectedToBatch(selected, (r) => r.displayName);
      setNotice(result.message);
      setNotAdded(result.notAdded);
    } finally { setBusy(false); reloadAll(); }
  };
  const addAgain = async (r) => {
    setBusy(true); clearMessages();
    try { await approveQrReprint(r.id); setNotice(`${r.displayName} was added to the Saved batch again.`); }
    catch (failure) { setNotice(qrMessage(failure, 'The request could not be added to the batch. Please try again.')); }
    finally { setBusy(false); reloadAll(); }
  };

  return (
    <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>
          Adding a learner to the Saved batch approves the request. Printing the batch closes it and tells the adviser.
        </p>
        {notice && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{notice}</p>}
        {notAdded.length > 0 && (
          <ul role="alert" style={{ listStyle: 'none', margin: '0 0 8px', padding: 0, fontSize: 13 }}>
            {notAdded.map(({ id, text }) => <li key={id} style={{ padding: '2px 0' }}>{text}</li>)}
          </ul>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn variant="ghost" disabled={busy || tickable.length === 0}
            onClick={() => setPicked(allSelected ? new Set() : new Set(tickable.map((r) => r.id)))}>{allSelected ? 'Clear selection' : 'Select all'}</Btn>
          <Btn loading={busy} disabled={selected.length === 0} onClick={addSelected}>{`Add to Saved batch (${selected.length})`}</Btn>
        </div>
        <TruncatedNote list={pending} />
      </Card>

      <RequestListState list={pending} empty={['No reprint requests waiting', 'QR reprint requests from class advisers appear here.']}>
        <QrRequestTable rows={rows} filter="pending" busy={busy} label="Reprint requests"
          tick={{ checked: (r) => selected.includes(r), onToggle: toggle }} onDecline={decline} />
      </RequestListState>

      {approved.error && (
        <Card style={{ padding: 20, marginBottom: 16 }}>
          <p role="alert" className="sims-feedback">Could not load the approved requests.</p>
          <Btn variant="ghost" onClick={() => approved.reload()}>Try again</Btn>
        </Card>
      )}
      {(attention.length > 0 || approved.truncated) && (
        <Card style={{ marginBottom: 16 }}>
          <h2 style={{ margin: 0, padding: '16px 20px 4px', fontSize: 14, fontWeight: 600 }}>Approved: needs action</h2>
          {approved.truncated && <div style={{ padding: '0 20px 12px' }}><TruncatedNote list={approved} /></div>}
          {attention.length > 0 && <QrRequestTable rows={attention} filter="approved" busy={busy} label="Approved: needs action" onApprove={addAgain} onDecline={decline} />}
        </Card>
      )}
      {declining && (
        <DeclineDialog request={declining} onClose={() => setDeclining(null)}
          onDone={(text) => { setDeclining(null); setNotice(text); reloadAll(); }} />
      )}
    </div>
  );
}
