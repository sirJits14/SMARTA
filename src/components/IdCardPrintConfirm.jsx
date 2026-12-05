import { useState } from 'react';
import { Confirm } from './ui.jsx';
import { isAdmin } from '../lib/access.js';
import { ADVISER_NOTICE_LINE, adviserNoticeSummary, adviserNoticeText, cardsLabel } from '../lib/idCardQueue.js';
import { markIdCardsPrinted } from '../data/idCards.js';

// Browsers don't report whether the printer actually printed, so after the
// print dialog closes the person at the printer says whether the cards came
// out right. Only admins can write learner records, so only they are asked.
// `adviserNotice` ({ sections, enrollments, schoolYear }) is given by Recently approved and the Saved
// batch: their prints tell class advisers in the Parent App (spec 2026-12-05), and the box says so.
export function useIdCardPrintConfirm(me, { onMarked, mark = markIdCardsPrinted, adviserNotice = null } = {}) {
  const [batch, setBatch] = useState(null);
  const [notice, setNotice] = useState('');

  const printAndConfirm = (students) => {
    setNotice('');
    window.print();
    if (isAdmin(me) && students.length > 0) setBatch(students);
  };

  const question = batch && (batch.length === 1 ? 'Did this card print correctly?' : `Did these ${cardsLabel(batch.length)} print correctly?`);
  const confirmDialog = batch && (
    <Confirm
      title="Mark as printed?"
      danger={false}
      message={adviserNotice ? `${question} ${ADVISER_NOTICE_LINE}` : question}
      label="Yes, mark as printed"
      cancelLabel="No, don't mark"
      onYes={async () => {
        await mark(batch, me);
        // The notice is informational only: if the count cannot be worked out, the learners are
        // already marked, so the Confirm still closes as before and just shows no notice.
        if (adviserNotice) {
          try { setNotice(adviserNoticeText(adviserNoticeSummary(batch, adviserNotice))); } catch { /* informational only */ }
        }
        setBatch(null); onMarked?.();
      }}
      onNo={() => setBatch(null)}
    />
  );

  return { printAndConfirm, confirmDialog, notice: notice ? <p role="status" style={{ margin: '0 0 8px', fontSize: 13 }}>{notice}</p> : null };
}
