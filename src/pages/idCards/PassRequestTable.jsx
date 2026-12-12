import { useRef, useState } from 'react';
import { Badge, Btn, Field, Modal } from '../../components/ui.jsx';
import { declineTempPassRequest } from '../../data/tempPasses.js';
import { DECLINE_REASON_MAX } from '../../../shared/tempPassRequests.js';
import { S, T } from '../../styles.js';
import { requestDate } from './RequestParts.jsx';

// What the temporary pass request tabs share (spec 2026-11-27 requests, 2026-12-12 tabs).
export const REASON_LABELS = { new: 'New pass', lost: 'Lost', damaged: 'Damaged' };
export const BLOCKER_TEXT = {
  'not-in-class': 'No longer enrolled in the requested class',
  inactive: 'Learner is not active',
  'no-lrn': 'No LRN on record',
  'official-printed': 'Official ID already issued',
};
export const blockerText = (request) => BLOCKER_TEXT[request.blocker] ?? 'Can no longer be met';

// Each request prints for its learner, with the learner's current section (the one the pass is placed
// in). A request whose learner or section is not loaded here cannot be prepared from this page.
export function requestTargets(requests, { studentsById, enrolled, sectionsById }) {
  return requests.flatMap((request) => {
    const student = studentsById.get(request.studentId);
    const section = sectionsById.get(enrolled.get(request.studentId)?.sectionId);
    return student && section ? [{ studentId: request.studentId, requestId: request.id, student, section }] : [];
  });
}

export const callableMessage = (error, fallback) => (String(error?.code ?? '').startsWith('functions/') && error.code !== 'functions/internal' && error.message
  ? error.message : fallback);

export function DeclineDialog({ request, name, onClose, onDeclined, onRefused }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submit = async (event) => {
    event.preventDefault();
    if (lock.current) return;
    const text = reason.trim();
    if (!text) { setError('Tell the adviser why the request is declined.'); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      await declineTempPassRequest(request.id, text);
      onDeclined();
    } catch (failure) {
      setError(callableMessage(failure, 'The request could not be declined. Please try again.'));
      onRefused();
    } finally { lock.current = false; setBusy(false); }
  };
  return (
    <Modal title="Decline request?" onClose={onClose} dismissible={!busy}>
      <form onSubmit={submit} noValidate>
        <p className="sims-dialog-body">{`Request for ${name}. The adviser sees this reason in the Parent App.`}</p>
        <Field label="Reason" error={error || undefined}>
          <textarea className="sims-input" rows={3} maxLength={DECLINE_REASON_MAX} required value={reason}
            onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <div className="sims-dialog-actions">
          <Btn type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant="danger" loading={busy}>Decline</Btn>
        </div>
      </form>
    </Modal>
  );
}

// One table for every temporary pass request list.
// tick: { verb, checked(r), enabled(r), onToggle(id) }, or null for no tick boxes. flags(r): what to show
// under the name. onDecline(r) and canDecline(r): the Decline button. status: { label, tone } in history,
// shown in a Status column in place of Photo. disabled: holds every control (while preparing).
export function PassRequestTable({ rows, nameOf, tick = null, flags = () => null, onDecline = null, canDecline = () => true,
  status = null, disabled = false, label = 'Requests' }) {
  return (
    <div className="sims-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={S.thead}>
          {tick && <th style={{ ...S.th, width: 1 }}><span className="sims-sr-only">{tick.verb}</span></th>}
          <th style={S.th}>Name</th><th style={S.th}>LRN</th><th style={S.th}>Section</th><th style={S.th}>Reason</th>
          <th style={S.th}>Requested by</th><th style={S.th}>Note</th><th style={S.th}>{status ? 'Status' : 'Photo'}</th>
          {onDecline && <th style={S.th}><span className="sims-sr-only">Actions</span></th>}
        </tr></thead>
        <tbody>{rows.map((r) => {
          const name = nameOf(r);
          const extra = flags(r);
          return (
            <tr key={r.id}>
              {tick && <td style={S.td}>
                <input type="checkbox" aria-label={`${tick.verb} ${name}`} checked={tick.checked(r)}
                  disabled={!tick.enabled(r) || disabled} onChange={() => tick.onToggle(r.id)} />
              </td>}
              <td style={S.tdStrong}>
                {name}
                {extra && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontWeight: 400 }}>{extra}</div>}
              </td>
              <td style={{ ...S.td, ...T.num }}>{r.lrn || '—'}</td>
              <td style={S.td}>{`Grade ${r.gradeLevel} - ${r.sectionName || '—'}`}</td>
              <td style={{ ...S.td, whiteSpace: 'nowrap' }}>{REASON_LABELS[r.reason] ?? '—'}</td>
              <td style={S.td}>
                {r.requestedByName || '—'}
                {r.createdAt && <div style={{ color: T.inkMuted }}>{requestDate(r.createdAt)}</div>}
              </td>
              <td style={{ ...S.td, minWidth: 180, maxWidth: 320, overflowWrap: 'break-word' }}>{r.note || '—'}</td>
              <td style={S.td}>{status ? <Badge tone={status.tone}>{status.label}</Badge> : r.hasPhoto ? 'Yes' : <Badge tone="neutral">No photo</Badge>}</td>
              {onDecline && <td style={S.tdActions}>
                {canDecline(r) && (
                  <Btn variant="ghost-danger" aria-label={`Decline the request for ${name}`} disabled={disabled}
                    onClick={() => onDecline(r)}>Decline</Btn>
                )}
              </td>}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
