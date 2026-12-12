import { useMemo, useState } from 'react';
import { Card } from '../../components/ui.jsx';
import { listTempPassRequests } from '../../data/tempPasses.js';
import { canApprovePasses } from '../../../shared/tempPass.js';
import { isSelfPrint } from '../../../shared/tempPassRequests.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';
import { PassRequestTable } from './PassRequestTable.jsx';
import { RequestListState, StatusFilter, TruncatedNote } from './RequestParts.jsx';
import { useRequestList } from './useRequestList.js';

const FILTERS = [['approved', 'Approved: adviser can print'], ['printed', 'Printed'], ['declined', 'Declined']];
const STATUS = {
  approved: { label: 'Approved: adviser can print', tone: 'info' },
  printed: { label: 'Printed', tone: 'success' },
  declined: { label: 'Declined', tone: 'warning' },
};
const EMPTY = {
  approved: ['No approved requests', 'Passes approved for advisers to print this school year appear here.'],
  printed: ['No printed requests yet', 'Requests marked as printed this school year appear here.'],
  declined: ['No declined requests', 'Requests declined this school year appear here.'],
};

// Logistic operators never see requests advisers print (spec 2026-12-12), and only those are approved.
export const historyFilters = (me) => (canApprovePasses(me) ? FILTERS : FILTERS.filter(([key]) => key !== 'approved'));
export const historyRows = (rows, me) => (canApprovePasses(me) ? rows : rows.filter((r) => !isSelfPrint(r)));

// Temporary pass › Request history: finished requests this school year, read-only.
export default function PassHistoryTab({ me, students }) {
  const filters = historyFilters(me);
  const [filter, setFilter] = useState(filters[0][0]);
  const list = useRequestList(listTempPassRequests, filter);
  const rows = useMemo(() => historyRows(list.requests, me), [list.requests, me]);
  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const nameOf = (r) => { const student = studentsById.get(r.studentId); return student ? fullName(student) : r.displayName || 'A learner'; };
  return (
    <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <StatusFilter filters={filters} value={filter} onChange={setFilter} />
        <TruncatedNote list={list} />
      </Card>
      <RequestListState list={{ ...list, requests: rows }} empty={EMPTY[filter]}>
        <PassRequestTable rows={rows} nameOf={nameOf} status={STATUS[filter]} label="Request history" />
      </RequestListState>
    </div>
  );
}
