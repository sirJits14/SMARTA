import S from '../strings.js';
import Icon from './Icon.jsx';
import LearnerAvatar from './LearnerAvatar.jsx';
import { listName } from '../lib/learnerOrder.js';
import { tapLine, rowLabel } from '../lib/lastTap.js';
import { latestTap } from '../../../shared/learnerTap.js';
import { manilaDate } from '../../../shared/dates.js';

// A Messages-style row on Home: the learner's formal name and the latest kiosk tap's time (or day) on top,
// then the tap and the section as the muted preview. The blue dot means the learner entered and has not left today.
export default function HomeLearnerRow({ link, data, error, navigate, todayDate = manilaDate() }) {
  const name = listName(data, link.learnerName);
  const avatar = <LearnerAvatar name={data?.displayName || link.learnerName} studentId={link.studentId} version={error ? undefined : data?.photoUpdatedAt?.seconds} />;
  if (error === 'permission-denied') {
    return (
      <li className="learner-row">
        {avatar}
        <span className="learner-row-body">
          <span className="learner-row-top"><span className="learner-row-name">{name}</span></span>
          <span className="learner-row-preview learner-row-preview--warn">{S.accessEnded}</span>
        </span>
      </li>
    );
  }
  const line = tapLine(latestTap(data, todayDate), todayDate);
  return (
    <li>
      <button type="button" className="learner-row" onClick={() => navigate(`/learner/${link.studentId}`)}
        aria-label={rowLabel({ name, line, inSchool: line.inSchool, extra: [data?.sectionLabel, S.homeViewHistory] })}>
        {line.inSchool && <span className="learner-row-dot" aria-hidden="true" />}
        {avatar}
        <span className="learner-row-body">
          <span className="learner-row-top">
            <span className="learner-row-name">{name}</span>
            {line.when && <span className="learner-row-time">{line.when}</span>}
            <span className="learner-row-chevron" aria-hidden="true"><Icon name="chevron" size={16} /></span>
          </span>
          <span className="learner-row-preview">{[line.text, data?.sectionLabel].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    </li>
  );
}
