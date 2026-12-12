import { useState } from 'react';
import { Card } from '../../components/ui.jsx';
import { listQrReprintRequests } from '../../data/qrReprints.js';
import { T } from '../../styles.js';
import { QrRequestTable } from './QrRequestsTab.jsx';
import { RequestListState, StatusFilter, TruncatedNote } from './RequestParts.jsx';
import { useRequestList } from './useRequestList.js';

const FILTERS = [['approved', 'Approved: in Saved batch'], ['printed', 'Printed'], ['declined', 'Declined']];
const EMPTY = {
  approved: ['No approved requests', 'Approved requests wait here until their cards are printed.'],
  printed: ['No printed requests yet', 'Requests closed by printing this school year appear here.'],
  declined: ['No declined requests', 'Requests declined this school year appear here.'],
};

// Official QR ID › Request history (spec 2026-12-12): read-only. Approved requests that need action are
// handled on Reprint requests.
export default function QrHistoryTab() {
  const [filter, setFilter] = useState('approved');
  const list = useRequestList(listQrReprintRequests, filter);
  return (
    <div className="id-cards-controls" style={{ fontFamily: T.body, color: T.ink }}>
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <StatusFilter filters={FILTERS} value={filter} onChange={setFilter} />
        <TruncatedNote list={list} />
      </Card>
      <RequestListState list={list} empty={EMPTY[filter]}>
        <QrRequestTable rows={list.requests} filter={filter} busy={false} readOnly label="Request history" />
      </RequestListState>
    </div>
  );
}
