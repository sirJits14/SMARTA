import { useCallback, useMemo, useState } from 'react';
import { useDocResource } from '../../hooks/useCollection.js';
import { Badge, Btn, Card } from '../../components/ui.jsx';
import { TempPassSheets } from '../../components/TempPassPrintable.jsx';
import { isAdmin } from '../../lib/access.js';
import { splitWaiting } from '../../lib/idCardTabs.js';
import { fullName } from '../../lib/roster.js';
import { passSectionLine, previewKey } from '../../lib/tempPass.js';
import { T } from '../../styles.js';
import { usePassPrinting } from './usePassPrinting.js';
import { NotPreparedList, PrintButtons, PrintMessages } from './PassPrintParts.jsx';
import { DeclineDialog, PassRequestTable, blockerText, requestTargets } from './PassRequestTable.jsx';
import { RequestListState, TruncatedNote } from './RequestParts.jsx';

// To print (spec 2026-12-12): waiting requests the office prints. Administrators, grade level coordinators
// (own grade) and logistic operators prepare, print and mark them, or decline them.
// pending: the waiting list IDCardsPage shares with the tab counts; onRequestsChanged reloads it.
export default function PassPrintTab({ me, schoolYear, sections, enrollments, students, passes, pending, onRequestsChanged }) {
  const admin = isAdmin(me);
  const settingsResource = useDocResource('settings/app');
  const principalName = String(settingsResource.data?.principalName ?? '').trim();
  const principalTitle = String(settingsResource.data?.principalTitle ?? '').trim();
  const principalMissing = !settingsResource.loading && (!principalName || !principalTitle);
  const canPrepare = !settingsResource.loading && !principalMissing;

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const enrolled = useMemo(() => new Map(enrollments
    .filter((e) => e.status === 'enrolled' && e.schoolYear === schoolYear).map((e) => [e.studentId, e])), [enrollments, schoolYear]);
  const sectionsById = useMemo(() => new Map(sections.filter((s) => s.schoolYear === schoolYear).map((s) => [s.id, s])), [sections, schoolYear]);
  const waiting = useMemo(() => splitWaiting(pending?.requests ?? []).toPrint, [pending]);
  const targetOf = useMemo(() => new Map(requestTargets(waiting, { studentsById, enrolled, sectionsById }).map((t) => [t.requestId, t])),
    [waiting, studentsById, enrolled, sectionsById]);
  // A request that can no longer be met is declined, even when prepared (the server allows that), never printed.
  const tickable = useCallback((r) => !r.blocker && targetOf.has(r.id), [targetOf]);
  const printableIds = useMemo(() => waiting.filter(tickable).map((r) => r.id), [waiting, tickable]);

  const [picked, setPicked] = useState(() => new Set());
  const selected = useMemo(() => printableIds.filter((id) => picked.has(id)), [printableIds, picked]);
  const allSelected = printableIds.length > 0 && selected.length === printableIds.length;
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

  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setPicked(allSelected ? new Set() : new Set(printableIds));
  const prepare = () => { setDeclined(''); printing.prepare(selected.map((id) => targetOf.get(id))); };
  const nameOfRequest = (r) => { const student = studentsById.get(r.studentId); return student ? fullName(student) : r.displayName || 'A learner'; };
  const nameOf = ({ studentId, requestId }) => nameOfRequest(waiting.find((x) => x.id === requestId) ?? { studentId });
  const flags = (r) => {
    const missing = !r.blocker && !targetOf.has(r.id);
    if (!r.prepared && !r.blocker && !missing) return null;
    return (
      <>
        {r.prepared && <Badge tone="info">Prepared</Badge>}
        {r.blocker && <Badge tone="warning">Decline suggested</Badge>}
        {r.blocker && <span style={{ color: T.inkMuted }}>{blockerText(r)}</span>}
        {missing && <span style={{ color: T.inkMuted }}>Learner record not available here</span>}
      </>
    );
  };

  return (
    <>
      <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
        <Card style={{ padding: 20, marginBottom: 16 }}>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: T.inkMuted }}>The office prints these. Mark them as printed once the passes are out.</p>
          <PrintMessages printing={printing} admin={admin} principalMissing={principalMissing} />
          {declined && <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{declined}</p>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn variant="ghost" disabled={printableIds.length === 0 || preparing} onClick={toggleAll}>
              {allSelected ? 'Clear selection' : 'Select all printable'}
            </Btn>
            <PrintButtons printing={printing} count={selected.length} canPrepare={canPrepare} onPrepare={prepare} />
          </div>
          <TruncatedNote list={pending} />
        </Card>

        <NotPreparedList preview={preview} nameOf={nameOf} />

        <RequestListState list={{ ...pending, requests: waiting }} empty={['No passes to print', 'Requests the office prints appear here.']}>
          <PassRequestTable rows={waiting} nameOf={nameOfRequest} label="Passes to print" disabled={preparing}
            tick={{ verb: 'Select', checked: (r) => selected.includes(r.id), enabled: tickable, onToggle: toggle }}
            flags={flags} onDecline={(r) => { setDeclined(''); setDeclining(r); }} canDecline={(r) => !r.prepared || !!r.blocker} />
        </RequestListState>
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
