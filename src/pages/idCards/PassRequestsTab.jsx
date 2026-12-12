import { useCallback, useMemo, useState } from 'react';
import { useDocResource } from '../../hooks/useCollection.js';
import { Badge, Btn, Card, EmptyState } from '../../components/ui.jsx';
import { TempPassSheets } from '../../components/TempPassPrintable.jsx';
import { listTempPassRequests } from '../../data/tempPasses.js';
import { canApprovePasses } from '../../../shared/tempPass.js';
import { isSelfPrint } from '../../../shared/tempPassRequests.js';
import { isAdmin } from '../../lib/access.js';
import { fullName } from '../../lib/roster.js';
import { passSectionLine, previewKey } from '../../lib/tempPass.js';
import { S, T } from '../../styles.js';
import { usePassPrinting } from './usePassPrinting.js';
import { NotPreparedList, PrintButtons, PrintMessages } from './PassPrintParts.jsx';
import RequestSwitch from './RequestSwitch.jsx';
import ApprovePasses from './ApprovePasses.jsx';
import { BLOCKER_TEXT, DeclineDialog, REASON_LABELS, requestTargets } from './PassRequestTable.jsx';
import { useRequestList } from './useRequestList.js';

// Adviser requests for temporary passes (spec 2026-11-27 requests): administrators, grade level
// coordinators (own grade) and logistic operators prepare, print and mark them, or decline them.
// Advisers' own printing is approved by administrators and grade level coordinators (spec 2026-12-10).
const FILTERS = [['pending', 'Waiting'], ['approved', 'Approved'], ['printed', 'Printed'], ['declined', 'Declined']];
const EMPTY = {
  pending: ['No requests waiting', 'Requests from class advisers appear here.'],
  approved: ['No approved requests', 'Passes approved for advisers to print this school year appear here.'],
  printed: ['No printed requests yet', 'Requests marked as printed this school year appear here.'],
  declined: ['No declined requests', 'Requests declined this school year appear here.'],
};

// Waiting requests as state. IDCardsPage uses it until the tabs are reorganized (Task 9 deletes this file).
export const usePassRequestList = (status, enabled = true) => useRequestList(listTempPassRequests, status, enabled);

export const requestsTabLabel = (count, truncated = false) => (count > 0 ? `Requests · ${count}${truncated ? '+' : ''}` : 'Requests');

// pending: the waiting requests from usePassRequestList('pending') (IDCardsPage shares them with the
// tab label and the Temporary passes tab). onRequestsChanged reloads them.
export default function PassRequestsTab({ me, schoolYear, sections, enrollments, students, passes, pending, onRequestsChanged }) {
  const admin = isAdmin(me);
  const approver = canApprovePasses(me);
  const settingsResource = useDocResource('settings/app');
  const principalName = String(settingsResource.data?.principalName ?? '').trim();
  const principalTitle = String(settingsResource.data?.principalTitle ?? '').trim();
  const principalMissing = !settingsResource.loading && (!principalName || !principalTitle);
  const canPrepare = !settingsResource.loading && !principalMissing;

  const [filter, setFilter] = useState('pending');
  const history = usePassRequestList(filter, filter !== 'pending');
  const list = filter === 'pending' ? pending : history;
  const reloadList = filter === 'pending' ? onRequestsChanged : history.reload;

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const enrolled = useMemo(() => new Map(enrollments
    .filter((e) => e.status === 'enrolled' && e.schoolYear === schoolYear).map((e) => [e.studentId, e])), [enrollments, schoolYear]);
  const sectionsById = useMemo(() => new Map(sections.filter((s) => s.schoolYear === schoolYear).map((s) => [s.id, s])), [sections, schoolYear]);
  const waiting = useMemo(() => pending?.requests ?? [], [pending]);
  const targetOf = useMemo(() => new Map(requestTargets(waiting, { studentsById, enrolled, sectionsById }).map((t) => [t.requestId, t])),
    [waiting, studentsById, enrolled, sectionsById]);
  // A request that can no longer be met is declined, even when prepared (the server allows that), never printed.
  const tickable = useCallback((r) => !isSelfPrint(r) && !r.blocker && targetOf.has(r.id), [targetOf]);
  const printableIds = useMemo(() => waiting.filter(tickable).map((r) => r.id), [waiting, tickable]);

  const [picked, setPicked] = useState(() => new Set());
  const selected = useMemo(() => printableIds.filter((id) => picked.has(id)), [printableIds, picked]);
  const allSelected = printableIds.length > 0 && selected.length === printableIds.length;
  // Approving has its own selection: these passes are printed by the adviser, never here.
  const approvable = useMemo(() => (approver ? waiting.filter((r) => isSelfPrint(r) && !r.blocker) : []), [approver, waiting]);
  const [toApprove, setToApprove] = useState(() => new Set());
  const approving = useMemo(() => approvable.filter((r) => toApprove.has(r.id)), [approvable, toApprove]);
  const allApproving = approvable.length > 0 && approving.length === approvable.length;
  // The selection does not depend on the filter, so the filter is not part of the key.
  const selectionKey = previewKey({ sectionId: 'requests', principalName, principalTitle,
    learners: selected.map((requestId) => {
      const { studentId, student, section } = targetOf.get(requestId);
      return { id: studentId, name: fullName(student), lrn: student.lrn, requestId, photo: student.photo?.path, sectionLine: passSectionLine(section) };
    }) });

  const passesById = useMemo(() => new Map(passes.map((p) => [p.id, p])), [passes]);
  const printing = usePassPrinting({ principalName, principalTitle, passesById, selectionKey,
    onPrepared: onRequestsChanged, onMarked: onRequestsChanged });
  const { preview, preparing } = printing;
  const [declining, setDeclining] = useState(null);
  const [declined, setDeclined] = useState('');

  const flip = (set) => (id) => set((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggle = flip(setPicked);
  const toggleApprove = flip(setToApprove);
  const toggleAll = () => setPicked(allSelected ? new Set() : new Set(printableIds));
  const prepare = () => { setDeclined(''); printing.prepare(selected.map((id) => targetOf.get(id))); };
  const nameOfRequest = (r) => {
    const student = studentsById.get(r.studentId);
    return student ? fullName(student) : r.displayName || 'A learner';
  };
  const nameOf = ({ studentId, requestId }) => {
    const r = waiting.find((x) => x.id === requestId) ?? { studentId };
    return nameOfRequest(r);
  };
  const isWaiting = filter === 'pending';
  const rows = list?.requests ?? [];

  return (
    <>
      <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
        <Card style={{ padding: 20, marginBottom: 16 }}>
          <RequestSwitch me={me} settings={settingsResource.data} loading={settingsResource.loading} error={settingsResource.error} />
          <PrintMessages printing={printing} admin={admin} principalMissing={principalMissing} />
          {declined && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{declined}</p>}
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div role="group" aria-label="Show requests" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {FILTERS.map(([key, label]) => (
                <Btn key={key} variant={filter === key ? 'solid' : 'ghost'} aria-pressed={filter === key}
                  disabled={preparing} onClick={() => { setFilter(key); setDeclined(''); }}>{label}</Btn>
              ))}
            </div>
            {isWaiting && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Btn variant="ghost" disabled={printableIds.length === 0 || preparing} onClick={toggleAll}>
                  {allSelected ? 'Clear selection' : 'Select all printable'}
                </Btn>
                <PrintButtons printing={printing} count={selected.length} canPrepare={canPrepare} onPrepare={prepare} />
              </div>
            )}
          </div>
          {isWaiting && approver && (
            <ApprovePasses selected={approving} total={approvable.length} allSelected={allApproving} disabled={preparing} canApprove={canPrepare}
              nameOf={nameOfRequest} onToggleAll={() => setToApprove(allApproving ? new Set() : new Set(approvable.map((r) => r.id)))}
              onDone={() => onRequestsChanged?.()} />
          )}
          {list?.truncated && <p style={{ margin: '10px 0 0', fontSize: 13, color: T.inkMuted }}>Only the first 200 requests are shown.</p>}
        </Card>

        <NotPreparedList preview={preview} nameOf={nameOf} />

        {list?.error ? (
          <Card style={{ padding: 20, marginBottom: 16 }}>
            <p role="alert" className="sims-feedback">Could not load the requests. Please try again.</p>
            <Btn onClick={() => reloadList?.()}>Try again</Btn>
          </Card>
        ) : list?.loading && rows.length === 0 ? (
          <div className="sims-loading" role="status"><span className="sims-sr-only">Loading requests…</span>
            <div className="sims-skeleton" aria-hidden="true"><span /><span /><span /></div></div>
        ) : rows.length === 0 ? (
          <Card style={{ padding: 20, marginBottom: 16 }}>
            <EmptyState title={EMPTY[filter][0]} hint={EMPTY[filter][1]} />
          </Card>
        ) : (
          <Card style={{ marginBottom: 16 }}>
            <div className="sims-table-scroll" role="region" aria-label="Requests" tabIndex={0}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead><tr style={S.thead}>
                  {isWaiting && <th style={{ ...S.th, width: 1 }}><span className="sims-sr-only">Select</span></th>}
                  <th style={S.th}>Name</th><th style={S.th}>LRN</th><th style={S.th}>Section</th><th style={S.th}>Reason</th>
                  <th style={S.th}>Requested by</th><th style={S.th}>Note</th><th style={S.th}>Photo</th>
                  {isWaiting && <th style={S.th}><span className="sims-sr-only">Actions</span></th>}
                </tr></thead>
                <tbody>{rows.map((r) => {
                  const name = nameOfRequest(r);
                  const suggest = isWaiting && !!r.blocker;
                  const self = isSelfPrint(r);
                  const missing = isWaiting && !self && !suggest && !targetOf.has(r.id);
                  return (
                    <tr key={r.id}>
                      {isWaiting && <td style={S.td}>
                        {!self ? (
                          <input type="checkbox" aria-label={`Select ${name}`} checked={selected.includes(r.id)}
                            disabled={!tickable(r) || preparing} onChange={() => toggle(r.id)} />
                        ) : approver && (
                          <input type="checkbox" aria-label={`Approve ${name}`} checked={approving.includes(r)}
                            disabled={!approvable.includes(r) || preparing} onChange={() => toggleApprove(r.id)} />
                        )}
                      </td>}
                      <td style={S.tdStrong}>
                        {name}
                        {(self || suggest || r.prepared || missing) && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontWeight: 400 }}>
                            {self && <Badge tone="accent">Adviser will print</Badge>}
                            {self && isWaiting && !approver && <span style={{ color: T.inkMuted }}>Needs approval</span>}
                            {r.prepared && isWaiting && <Badge tone="info">Prepared</Badge>}
                            {suggest && <Badge tone="warning">Decline suggested</Badge>}
                            {r.blocker && isWaiting && <span style={{ color: T.inkMuted }}>{BLOCKER_TEXT[r.blocker] ?? 'Can no longer be met'}</span>}
                            {missing && <span style={{ color: T.inkMuted }}>Learner record not available here</span>}
                          </div>
                        )}
                      </td>
                      <td style={{ ...S.td, ...T.num }}>{r.lrn || '—'}</td>
                      <td style={S.td}>{`Grade ${r.gradeLevel} - ${r.sectionName || '—'}`}</td>
                      <td style={{ ...S.td, whiteSpace: 'nowrap' }}>{REASON_LABELS[r.reason] ?? '—'}</td>
                      <td style={S.td}>{r.requestedByName || '—'}</td>
                      <td style={{ ...S.td, minWidth: 180, maxWidth: 320, overflowWrap: 'break-word' }}>{r.note || '—'}</td>
                      <td style={S.td}>{r.hasPhoto ? 'Yes' : <Badge tone="neutral">No photo</Badge>}</td>
                      {isWaiting && <td style={S.tdActions}>
                        {(!self || approver) && (!r.prepared || r.blocker) && (
                          <Btn variant="ghost-danger" aria-label={`Decline the request for ${name}`} disabled={preparing}
                            onClick={() => { setDeclined(''); setDeclining(r); }}>Decline</Btn>
                        )}
                      </td>}
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      {preview && preview.items.length > 0 && <TempPassSheets passes={preview.items} />}
      {declining && (
        <DeclineDialog request={declining} name={nameOfRequest(declining)} onClose={() => setDeclining(null)}
          onDeclined={() => { setDeclining(null); setDeclined('Request declined. The adviser was notified.'); onRequestsChanged?.(); }}
          onRefused={() => onRequestsChanged?.()} />
      )}
    </>
  );
}
