import { lazy, Suspense } from 'react';
import S from '../strings.js';
import { Btn, Banner, Spinner, EmptyState } from '../components/ui.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useLinks } from '../hooks/useLinks.js';
import { useDocs } from '../hooks/useDoc.js';
import HomeLearnerRow from '../components/HomeLearnerRow.jsx';
import { orderLearners } from '../lib/learnerOrder.js';
import { notificationState } from '../lib/notificationState.js';
import { useDeviceStatus } from '../lib/notifications.js';
import { isDepedEmail } from '../lib/relationships.js';

// Only DepEd accounts with a link from an old adviser slip ever load this.
const LegacyAdviserLinks = lazy(() => import('../components/LegacyAdviserLinks.jsx'));

export default function Home({ user, profile, route, navigate }) {
  const { links, adviserLinks } = useLinks(user.uid);
  const docs = useDocs((links || []).map((l) => `learners/${l.studentId}`));
  const device = useDeviceStatus(user.uid);
  const notif = notificationState({ ...device, accountEnabled: profile?.notificationsEnabled !== false });
  const header = <PageHeader title={S.homeTitle} logo="/icons/icon-192.png" />;
  // Wait for every learner doc so the list appears once, already in order.
  const entries = links?.map((link) => ({ link, data: undefined, ...docs[`learners/${link.studentId}`] }));
  if (!entries || entries.some((e) => e.data === undefined)) return <>{header}<Spinner label={S.loading} /></>;
  return (
    <>
      {header}
      {route?.query.changed === 'adviser' && <Banner tone="info">{S.relMovedToAdviser}</Banner>}
      {entries.length > 0 && notif === 'off' && <Banner action={<Btn onClick={() => navigate('/settings')} style={{ padding: '6px 12px', minHeight: 36 }}>{S.notifBannerButton}</Btn>}>{S.notifBannerTitle}</Banner>}
      {entries.length === 0 && <EmptyState title={S.homeNoLinks} hint={S.homeLinkHint} />}
      {entries.length === 0 && <Btn onClick={() => navigate('/join?role=family')} style={{ width: '100%' }}>{S.homeLinkLearners}</Btn>}
      {entries.length > 0 && (
        <ul className="learner-list" aria-label={S.homeLearnersLabel}>
          {orderLearners(entries).map((e) => <HomeLearnerRow key={e.link.id} {...e} navigate={navigate} />)}
        </ul>
      )}
      {isDepedEmail(user.email) && adviserLinks?.length > 0 && <Suspense fallback={null}><LegacyAdviserLinks links={adviserLinks} /></Suspense>}
    </>
  );
}
