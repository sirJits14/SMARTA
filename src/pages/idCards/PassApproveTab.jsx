import { useMemo, useState } from 'react';
import { useDocResource } from '../../hooks/useCollection.js';
import { Badge, Card } from '../../components/ui.jsx';
import { isAdmin } from '../../lib/access.js';
import { splitWaiting } from '../../lib/idCardTabs.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';
import ApprovePasses from './ApprovePasses.jsx';
import { PrincipalMissing } from './PassPrintParts.jsx';
import { DeclineDialog, PassRequestTable, blockerText } from './PassRequestTable.jsx';
import { RequestListState, TruncatedNote } from './RequestParts.jsx';

// To approve (spec 2026-12-12): waiting requests that advisers print themselves, for administrators and
// grade level coordinators (own grade; the server lists only those). pending: the waiting list IDCardsPage
// shares with the tab counts; onRequestsChanged reloads it.
export default function PassApproveTab({ me, students, pending, onRequestsChanged }) {
  const admin = isAdmin(me);
  const settings = useDocResource('settings/app');
  const principalMissing = !settings.loading
    && (!String(settings.data?.principalName ?? '').trim() || !String(settings.data?.principalTitle ?? '').trim());
  const canApprove = !settings.loading && !principalMissing;

  const requests = useMemo(() => splitWaiting(pending?.requests ?? []).toApprove, [pending]);
  const approvable = useMemo(() => requests.filter((r) => !r.blocker), [requests]);
  const [picked, setPicked] = useState(() => new Set());
  // Derived from the live list, so a request approved or declined elsewhere drops out of the selection.
  const selected = useMemo(() => approvable.filter((r) => picked.has(r.id)), [approvable, picked]);
  const allSelected = approvable.length > 0 && selected.length === approvable.length;
  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const nameOf = (r) => { const student = studentsById.get(r.studentId); return student ? fullName(student) : r.displayName || 'A learner'; };
  const [declining, setDeclining] = useState(null);
  const [declined, setDeclined] = useState('');

  return (
    <>
      <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
        <Card style={{ padding: 20, marginBottom: 16 }}>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>Advisers print these passes themselves after you approve them.</p>
          {principalMissing && <PrincipalMissing admin={admin} />}
          {declined && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{declined}</p>}
          <ApprovePasses selected={selected} total={approvable.length} allSelected={allSelected} disabled={false} canApprove={canApprove}
            nameOf={nameOf} onToggleAll={() => setPicked(allSelected ? new Set() : new Set(approvable.map((r) => r.id)))}
            onDone={() => onRequestsChanged?.()} />
          <TruncatedNote list={pending} />
        </Card>

        <RequestListState list={{ ...pending, requests }}
          empty={['No passes waiting for approval', 'Requests from advisers who print their own passes appear here.']}>
          <PassRequestTable rows={requests} nameOf={nameOf} label="Passes to approve"
            tick={{ verb: 'Approve', checked: (r) => selected.includes(r), enabled: (r) => !r.blocker, onToggle: toggle }}
            flags={(r) => (r.blocker ? (
              <><Badge tone="warning">Decline suggested</Badge><span style={{ color: T.inkMuted }}>{blockerText(r)}</span></>
            ) : null)}
            onDecline={(r) => { setDeclined(''); setDeclining(r); }} />
        </RequestListState>
      </div>

      {declining && (
        <DeclineDialog request={declining} name={nameOf(declining)} onClose={() => setDeclining(null)}
          onDeclined={() => { setDeclining(null); setDeclined('Request declined. The adviser was notified.'); onRequestsChanged?.(); }}
          onRefused={() => onRequestsChanged?.()} />
      )}
    </>
  );
}
