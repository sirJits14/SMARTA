import { useState } from 'react';
import { collection, query } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useCollectionResource, useDocResource, useSchoolYearEnrollments, useSharedQueryResource, useStaffCollectionResource } from '../hooks/useCollection.js';
import { ResourceState } from '../components/ui.jsx';
import { SegmentCount } from '../components/GradePills.jsx';
import { listTempPassRequests } from '../data/tempPasses.js';
import { listQrReprintRequests } from '../data/qrReprints.js';
import { countLabel, countText, groupCount, groupOf, idCardGroups, landingTab, splitWaiting, tabKeys, waitingLists } from '../lib/idCardTabs.js';
import { S } from '../styles.js';
import BySectionTab from './idCards/BySectionTab.jsx';
import SavedBatchTab from './idCards/SavedBatchTab.jsx';
import RecentlyApprovedTab from './idCards/RecentlyApprovedTab.jsx';
import TempPassesTab from './idCards/TempPassesTab.jsx';
import QrRequestsTab from './idCards/QrRequestsTab.jsx';
import QrHistoryTab from './idCards/QrHistoryTab.jsx';
import PassApproveTab from './idCards/PassApproveTab.jsx';
import PassPrintTab from './idCards/PassPrintTab.jsx';
import PassHistoryTab from './idCards/PassHistoryTab.jsx';
import RequestSwitch from './idCards/RequestSwitch.jsx';
import { useRequestList } from './idCards/useRequestList.js';

const STORAGE = 'sims.idCards.tab';
const readSaved = () => { try { return localStorage.getItem(STORAGE) ?? ''; } catch { return ''; } };

// Official cards: administrators only, from the whole-school collections.
function OfficialCardsPanel({ tab, me, schoolYear, approvedResource }) {
  const sectionsResource = useCollectionResource('sections');
  const enrollmentsResource = useSchoolYearEnrollments(schoolYear);
  const studentsResource = useCollectionResource('students');
  const batchResource = useCollectionResource('id_card_batch');
  const resources = [sectionsResource, enrollmentsResource, studentsResource];
  if (resources.some(r => r.loading || r.error)) return <ResourceState resources={resources}/>;
  const data = { me, schoolYear, sections: sectionsResource.data, enrollments: enrollmentsResource.data, students: studentsResource.data };
  return tab === 'qr-section' ? <BySectionTab {...data} />
    : tab === 'qr-batch' ? <ResourceState resources={[batchResource]}><SavedBatchTab {...data} batchDocs={batchResource.data} /></ResourceState>
    : <ResourceState resources={[approvedResource]}><RecentlyApprovedTab {...data} approvedDocs={approvedResource.data} /></ResourceState>;
}

// The temporary pass tabs read through the staff-scoped queries, so a grade level coordinator never asks
// for rows outside their grade and a logistic operator reads only sections, enrollments, learners and
// passes (plus settings/app in the tabs).
function PassesPanel({ tab, me, schoolYear, pending }) {
  const scope = { me, schoolYear };
  const resources = [
    useStaffCollectionResource('sections', scope),
    useStaffCollectionResource('enrollments', scope),
    useStaffCollectionResource('students', scope),
    useStaffCollectionResource('temp_passes', scope),
  ];
  if (resources.some(r => r.loading || r.error)) return <ResourceState resources={resources}/>;
  const [sections, enrollments, students, passes] = resources.map(r => r.data);
  const data = { me, schoolYear, sections, enrollments, students, passes, pending, onRequestsChanged: pending.reload };
  return tab === 'pass-approve' ? <PassApproveTab {...data} />
    : tab === 'pass-print' ? <PassPrintTab {...data} />
    : tab === 'pass-history' ? <PassHistoryTab {...data} />
    : <TempPassesTab {...data} />;
}

// Whether advisers can send requests sits above every temporary pass tab: it covers both kinds.
function PassGroupHeader({ me }) {
  const settings = useDocResource('settings/app');
  return <div className="id-cards-controls"><RequestSwitch me={me} settings={settings.data} loading={settings.loading} error={settings.error} /></div>;
}

// ID Cards (spec 2026-12-12): Official QR ID and Temporary pass, one tab per step, with waiting counts.
export default function IDCardsPage({ me, schoolYear }) {
  const groups = idCardGroups(me);
  const keys = tabKeys(groups);
  const loads = waitingLists(me);
  // The count on New learners. Only administrators may read this collection.
  const approvedResource = useSharedQueryResource(loads.qr ? 'id_card_approved|all' : 'id_card_approved|none',
    () => (loads.qr ? query(collection(db, 'id_card_approved')) : null));
  // Waiting requests: counted on the tabs and shared by the tabs that act on them.
  const pending = useRequestList(listTempPassRequests, 'pending', loads.passes);
  // The server lists QR reprint requests for administrators only, so no one else asks.
  const qrPending = useRequestList(listQrReprintRequests, 'pending', loads.qr);
  const [chosen, setChosen] = useState(() => landingTab(readSaved(), me));
  const tab = keys.includes(chosen) ? chosen : landingTab('', me);
  const group = groupOf(groups, tab);
  const { toApprove, toPrint } = splitWaiting(pending.requests);
  const counts = {
    qrWaiting: { count: qrPending.requests.length, truncated: qrPending.truncated, failed: !!qrPending.error },
    newLearners: { count: approvedResource.data.length, truncated: false, failed: !!approvedResource.error },
    toApprove: { count: toApprove.length, truncated: pending.truncated, failed: !!pending.error },
    toPrint: { count: toPrint.length, truncated: pending.truncated, failed: !!pending.error },
  };
  const setTab = (next) => {
    setChosen(next);
    // Each list is fresh when its tab opens; Print by section routes learners with a waiting request through it.
    if (next.startsWith('pass-') && loads.passes) pending.reload();
    if (next === 'qr-requests' && loads.qr) qrPending.reload();
    try { localStorage.setItem(STORAGE, next); } catch { /* the tab still switches without storage */ }
  };

  if (!group) {
    return (
      <div>
        <div className="id-cards-heading" style={S.plate}><h1 style={S.h1}>ID Cards</h1></div>
        <p role="status">ID cards and temporary passes are handled by administrators, grade level coordinators and logistic operators.</p>
      </div>
    );
  }

  const tabs = group.tabs;
  return (
    <div>
      <div className="id-cards-heading" style={S.plate}>
        <h1 style={S.h1}>ID Cards</h1>
      </div>

      {groups.length > 1 && (
        <div role="group" aria-label="Card type" className="sims-segmented id-cards-controls" style={{ marginBottom: 12 }}>
          {groups.map((g) => {
            const total = groupCount(g, counts);
            const text = countText(total.count, total.truncated);
            return (
              <button key={g.key} type="button" className="sims-segment" aria-pressed={g.key === group.key} onClick={() => { if (g.key !== group.key) setTab(g.tabs[0].key); }}>
                {g.label}{text && <SegmentCount count={text} />}
              </button>
            );
          })}
        </div>
      )}

      {group.key === 'pass' && <PassGroupHeader me={me} />}

      <div className="id-cards-controls sims-tabs" role="tablist" aria-label={group.label} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 18 }}>
        {tabs.map((t) => {
          const active = tab === t.key;
          const c = (t.count && counts[t.count]) || {};
          return <button key={t.key} role="tab" className="sims-tab" id={`id-cards-tab-${t.key}`}
            aria-selected={active} aria-controls={`id-cards-panel-${t.key}`} tabIndex={active ? 0 : -1}
            onClick={() => setTab(t.key)} onKeyDown={event => {
              const index = tabs.findIndex((x) => x.key === t.key);
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
                event.key === 'ArrowRight' ? (index + 1) % tabs.length :
                event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length : null;
              if (next === null) return;
              event.preventDefault(); setTab(tabs[next].key);
              document.getElementById(`id-cards-tab-${tabs[next].key}`)?.focus();
            }}>{countLabel(t.label, c.count, c.truncated, c.failed)}</button>;
        })}
      </div>

      <div key={tab} role="tabpanel" id={`id-cards-panel-${tab}`} aria-labelledby={`id-cards-tab-${tab}`} className="sims-page-transition">
        {tab === 'qr-requests' ? <QrRequestsTab pending={qrPending} onChanged={qrPending.reload} />
          : tab === 'qr-history' ? <QrHistoryTab />
          : group.key === 'pass' ? <PassesPanel tab={tab} me={me} schoolYear={schoolYear} pending={pending} />
          : <OfficialCardsPanel tab={tab} me={me} schoolYear={schoolYear} approvedResource={approvedResource} />}
      </div>
    </div>
  );
}
