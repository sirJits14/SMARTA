import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { usePrintReadiness } from '../../hooks/usePrintReadiness.js';
import { useAsyncAction } from '../../hooks/useAsyncAction.js';
import { ActionFeedback, Badge, Btn, Inp, Field, Card, EmptyState, Confirm } from '../../components/ui.jsx';
import IdCardsPrintSheets from '../../components/IdCardsPrintable.jsx';
import { useIdCardPrintConfirm } from '../../components/IdCardPrintConfirm.jsx';
import { addToIdCardBatch, removeFromIdCardBatch, clearIdCardBatch, markBatchPrinted } from '../../data/idCards.js';
import { enrolledEntries, buildBatchView, groupBySection, isIdCardPrinted, sheetFillLabel, sectionColorMap } from '../../lib/idCardQueue.js';
import { WAITING_TEXT, batchRowLine } from '../../lib/idCardBatchLog.js';
import { buildLearnerIndex, searchLearners } from '../../lib/search.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';
import BatchHistoryView from './BatchHistoryView.jsx';

const sectionLabel = (s) => `Grade ${s.gradeLevel} - ${s.name}${s.strand ? ` · ${s.strand}` : ''}`;
const SEARCH_LIMIT = 8;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const row = { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13, flexWrap: 'wrap' };
const subline = { display: 'block', color: T.inkMuted, fontSize: 12 };
// "Reprint": a card was printed for this LRN before (spec 2026-12-06). It used to read "Printed".
const Reprint = ({ student }) => (isIdCardPrinted(student) ? <Badge tone="accent">Reprint</Badge> : null);

export default function SavedBatchTab({ me, students, enrollments, sections, schoolYear, batchDocs }) {
  const [view, setView] = useState('batch');
  const enrolled = useMemo(() => enrolledEntries({ students, enrollments, sections, schoolYear }),
    [students, enrollments, sections, schoolYear]);
  const { printable, notPrintable } = useMemo(() => buildBatchView({ batchDocs, enrolled, students }),
    [batchDocs, enrolled, students]);
  const batchIds = useMemo(() => new Set(batchDocs.map((d) => d.id)), [batchDocs]);
  const groups = useMemo(() => groupBySection(printable), [printable]);
  const sectionColors = useMemo(() => sectionColorMap(printable), [printable]);
  const printableStudents = useMemo(() => printable.map((e) => e.student), [printable]);

  // Each batch learner as the history needs them: who they are, their section, and their batch entry.
  const docById = useMemo(() => new Map(batchDocs.map((d) => [d.id, d])), [batchDocs]);
  const items = useMemo(() => new Map([
    ...printable.map(({ student, section }) => [student.id, { studentId: student.id, student, section, entry: docById.get(student.id) || null }]),
    ...notPrintable.map(({ id, student }) => [id, { studentId: id, student, section: null, entry: docById.get(id) || null }]),
  ]), [printable, notPrintable, docById]);
  const itemOf = (student) => items.get(student.id) || { studentId: student.id, student, section: null, entry: null };

  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const action = useAsyncAction();
  const searchIndex = useMemo(() => buildLearnerIndex(enrolled, (e) => e.student), [enrolled]);
  const searchQuery = useDeferredValue(query);
  const results = useMemo(() => (searchQuery.trim()
    ? searchLearners(searchIndex, searchQuery, { includeLrn: true, limit: SEARCH_LIMIT, accept: (e) => !batchIds.has(e.student.id) })
    : []), [searchIndex, batchIds, searchQuery]);

  const markPrinted = (printed, who) => markBatchPrinted(printed.map(itemOf), who, schoolYear);
  const { printAndConfirm, confirmDialog, notice } = useIdCardPrintConfirm(me, { mark: markPrinted, adviserNotice: { sections, enrollments, schoolYear } });
  const printRoot = useRef(null);
  const printKey = printable.map((e) => e.student.id + e.student.lrn + e.section.id).join(',');
  const printReady = usePrintReadiness(printRoot, printKey, printable.length);
  const fill = sheetFillLabel(printable.length);

  const add = (entry) => { setQuery(''); action.run('add', () => addToIdCardBatch(entry, me, schoolYear)); };
  const remove = (id) => action.run('remove', () => removeFromIdCardBatch(items.get(id), me, schoolYear));

  return (
    <>
      <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
        <div role="tablist" aria-label="Saved batch view" className="sims-segmented" style={{ marginBottom: 16 }}>
          <button type="button" role="tab" aria-selected={view === 'batch'} className="sims-segment" onClick={() => setView('batch')}>
            Batch <span className="sims-segment-count">{batchDocs.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={view === 'history'} className="sims-segment" onClick={() => setView('history')}>History</button>
        </div>

        {view === 'history' ? <BatchHistoryView enrolled={enrolled} schoolYear={schoolYear} batchIds={batchIds} /> : (
          <>
            <Card style={{ padding: 20, marginBottom: 16 }}>
              <ActionFeedback action={action} />
              {notice}
              <Field label="Add a learner">
                <Inp value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or LRN" />
              </Field>
              {results.length > 0 && (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {results.map((entry) => (
                    <li key={entry.student.id} style={row}>
                      <span style={{ flex: 1 }}>
                        <strong>{fullName(entry.student)}</strong>{' '}
                        <span style={{ ...T.num, color: T.inkMuted }}>{entry.student.lrn}</span>{' '}
                        <span style={{ color: T.inkMuted }}>· {sectionLabel(entry.section)}</span>
                      </span>
                      <Reprint student={entry.student} />
                      <Btn variant="ghost" disabled={action.busy} onClick={() => add(entry)} aria-label={`Add ${fullName(entry.student)}`}>Add</Btn>
                    </li>
                  ))}
                </ul>
              )}
              {searchQuery.trim() && results.length === 0 && (
                <p style={{ margin: 0, color: T.inkMuted, fontSize: 13 }}>No other enrolled learner matches “{searchQuery.trim()}”.</p>
              )}
            </Card>

            {batchDocs.length === 0 ? (
              <Card style={{ padding: 20 }}>
                <EmptyState title="The batch is empty" hint="Search above to add learners whose cards still need printing." />
              </Card>
            ) : (
              <>
                <Card style={{ position: 'sticky', top: 0, zIndex: 1, padding: '12px 20px', marginBottom: 12, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600 }}>{fill || 'Nothing in the batch can print yet'}</span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Btn variant="ghost" disabled={action.busy} onClick={() => setConfirmClear(true)}>Clear batch</Btn>
                    <Btn disabled={printable.length === 0 || !printReady} onClick={() => printAndConfirm(printableStudents)}>
                      {printable.length === 0 || printReady ? 'Print' : 'Preparing QR codes…'}
                    </Btn>
                  </div>
                </Card>

                {groups.map(({ section, entries }) => (
                  <Card key={section.id} style={{ padding: 16, marginBottom: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span aria-hidden="true" title="Card border color when printed" style={{ width: 14, height: 14, borderRadius: 3, border: `3px solid ${sectionColors.get(section.id)}`, boxSizing: 'border-box', flex: 'none' }} />
                      {sectionLabel(section)} · {entries.length}
                    </div>
                    <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
                      {entries.map(({ student }) => (
                        <li key={student.id} style={row}>
                          <span style={{ flex: 1 }}>{fullName(student)}{' '}
                            <span style={{ ...T.num, color: T.inkMuted, fontSize: 12 }}>{student.lrn}</span>
                            <span style={subline}>{batchRowLine(docById.get(student.id))}</span></span>
                          <Badge tone="info">{WAITING_TEXT}</Badge>
                          <Reprint student={student} />
                          <Btn variant="ghost" disabled={action.busy} onClick={() => remove(student.id)} aria-label={`Remove ${fullName(student)}`}>Remove</Btn>
                        </li>
                      ))}
                    </ul>
                  </Card>
                ))}

                {notPrintable.length > 0 && (
                  <Card style={{ padding: 16, marginBottom: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>Not enrolled — won't print · {notPrintable.length}</div>
                    <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
                      {notPrintable.map(({ id, student }) => {
                        const name = student ? fullName(student) : 'Learner record not found';
                        return (
                          <li key={id} style={row}>
                            <span style={{ flex: 1, color: T.inkMuted }}>{name}{' '}
                              <span style={{ ...T.num, fontSize: 12 }}>{student?.lrn || id}</span>
                              <span style={subline}>{batchRowLine(docById.get(id))}</span></span>
                            <Btn variant="ghost" disabled={action.busy} onClick={() => remove(id)} aria-label={`Remove ${name}`}>Remove</Btn>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                )}
              </>
            )}
          </>
        )}
      </div>

      {printable.length > 0 && <div ref={printRoot}><IdCardsPrintSheets entries={printable} printOnly sectionCoded /></div>}
      {confirmDialog}
      {confirmClear && (
        <Confirm
          title="Clear the batch?"
          label="Clear batch"
          message={`Remove all ${plural(batchDocs.length, 'learner', 'learners')} from the batch? Nothing is marked printed.`}
          onYes={async () => { await clearIdCardBatch([...items.values()], me, schoolYear); setConfirmClear(false); }}
          onNo={() => setConfirmClear(false)}
        />
      )}
    </>
  );
}
