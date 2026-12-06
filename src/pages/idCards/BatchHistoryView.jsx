import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Btn, Card, EmptyState, Field, Inp, Sel } from '../../components/ui.jsx';
import { fetchBatchLogPage } from '../../data/idCardBatchLog.js';
import { EVENT_FILTERS, RANGE_FILTERS, eventLabel, eventTone, historyRangeStart, learnerSummary, logDetails } from '../../lib/idCardBatchLog.js';
import { personText, whenText } from '../../lib/learnerRequests.js';
import { buildLearnerIndex, searchLearners } from '../../lib/search.js';
import { fullName } from '../../lib/roster.js';
import { T } from '../../styles.js';

const SEARCH_LIMIT = 8;
const sectionLabel = (s) => `Grade ${s.gradeLevel} - ${s.name}${s.strand ? ` · ${s.strand}` : ''}`;
const row = { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13, flexWrap: 'wrap' };
const millis = (at) => at?.toMillis?.() ?? null;
const EMPTY_PAGE = { rows: [], last: null, more: false, filters: null };

// Saved batch › History (spec 2026-12-06): every add, removal, clear, print and decline, newest first.
// Picking a learner shows their whole timeline; the When filter applies only to everyone.
export default function BatchHistoryView({ enrolled, schoolYear, batchIds }) {
  const [query, setQuery] = useState('');
  const [learner, setLearner] = useState(null);
  const [event, setEvent] = useState('all');
  const [range, setRange] = useState('year');
  const [page, setPage] = useState(EMPTY_PAGE);
  const [status, setStatus] = useState({ loading: true, error: '' });
  const generation = useRef(0);

  const searchIndex = useMemo(() => buildLearnerIndex(enrolled, (e) => e.student), [enrolled]);
  const searchQuery = useDeferredValue(query);
  const results = useMemo(() => (!learner && searchQuery.trim()
    ? searchLearners(searchIndex, searchQuery, { includeLrn: true, limit: SEARCH_LIMIT }) : []), [searchIndex, searchQuery, learner]);

  const filters = useMemo(() => ({
    schoolYear,
    studentId: learner?.student.id ?? null,
    event: event === 'all' ? null : event,
    fromMs: learner ? null : historyRangeStart(range, Date.now()),
  }), [schoolYear, learner, event, range]);

  useEffect(() => {
    let live = true;
    generation.current += 1;
    setStatus({ loading: true, error: '' });
    fetchBatchLogPage(filters).then(
      (next) => { if (live) { setPage({ ...next, filters }); setStatus({ loading: false, error: '' }); } },
      (error) => { if (live) { setPage({ ...EMPTY_PAGE, filters }); setStatus({ loading: false, error: error.message }); } },
    );
    return () => { live = false; };
  }, [filters]);

  const loadMore = async () => {
    const mine = generation.current;
    setStatus({ loading: true, error: '' });
    try {
      const next = await fetchBatchLogPage({ ...filters, after: page.last });
      if (mine !== generation.current) return;
      setPage((prev) => ({ ...prev, rows: [...prev.rows, ...next.rows], last: next.last ?? prev.last, more: next.more }));
      setStatus({ loading: false, error: '' });
    } catch (error) {
      if (mine !== generation.current) return;
      setStatus({ loading: false, error: error.message });
    }
  };

  const pick = (entry) => { setLearner(entry); setQuery(''); };
  const loading = status.loading || page.filters !== filters;
  const showSummary = learner && event === 'all' && !loading && !status.error;

  return (
    <>
      <Card style={{ padding: 20, marginBottom: 16, display: 'grid', gap: 12 }}>
        {learner ? (
          <div style={{ ...row, fontSize: 14 }}>
            <span style={{ flex: 1 }}>
              <strong>{fullName(learner.student)}</strong>{' '}
              <span style={{ ...T.num, color: T.inkMuted }}>{learner.student.lrn}</span>{' '}
              <span style={{ color: T.inkMuted }}>· {sectionLabel(learner.section)}</span>
            </span>
            <Btn variant="ghost" onClick={() => setLearner(null)} aria-label="Show everyone">×</Btn>
          </div>
        ) : (
          <Field label="Learner">
            <Inp value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or LRN" />
          </Field>
        )}
        {results.length > 0 && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {results.map((entry) => (
              <li key={entry.student.id} style={row}>
                <span style={{ flex: 1 }}>
                  <strong>{fullName(entry.student)}</strong>{' '}
                  <span style={{ ...T.num, color: T.inkMuted }}>{entry.student.lrn}</span>{' '}
                  <span style={{ color: T.inkMuted }}>· {sectionLabel(entry.section)}</span>
                </span>
                <Btn variant="ghost" onClick={() => pick(entry)} aria-label={`Show history for ${fullName(entry.student)}`}>Show</Btn>
              </li>
            ))}
          </ul>
        )}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Field label="Event">
            <Sel value={event} onChange={(e) => setEvent(e.target.value)}>
              {EVENT_FILTERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Sel>
          </Field>
          {!learner && (
            <Field label="When">
              <Sel value={range} onChange={(e) => setRange(e.target.value)}>
                {RANGE_FILTERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </Sel>
            </Field>
          )}
        </div>
      </Card>

      <Card style={{ padding: 16 }}>
        {showSummary && (
          <p role="status" style={{ margin: '0 0 8px', fontWeight: 600 }}>{learnerSummary(page.rows, batchIds.has(learner.student.id))}</p>
        )}
        {status.error && <p role="alert" style={{ margin: '0 0 8px' }}>Could not load the history: {status.error}</p>}
        {page.rows.length === 0 && !loading && !status.error ? (
          <EmptyState title="No batch history for these filters." />
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {page.rows.map((r) => (
              <li key={r.id} style={{ ...row, alignItems: 'flex-start', padding: '8px 0' }}>
                <span style={{ minWidth: 76, flex: 'none' }}><Badge tone={eventTone(r.event)}>{eventLabel(r.event)}</Badge></span>
                <span style={{ flex: 1 }}>
                  <strong>{r.name || 'Learner record not found'}</strong>{' '}
                  <span style={{ ...T.num, color: T.inkMuted, fontSize: 12 }}>{r.lrn || r.studentId}</span>
                  {r.sectionLabel && <span style={{ color: T.inkMuted }}> · {r.sectionLabel}</span>}
                  <span style={{ display: 'block', color: T.inkMuted, fontSize: 12 }}>
                    {[`By ${personText(r.actorName || r.actor) || 'staff'}`, logDetails(r)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span style={{ ...T.num, color: T.inkMuted, fontSize: 12, flex: 'none', whiteSpace: 'nowrap' }}>{whenText(millis(r.at))}</span>
              </li>
            ))}
          </ul>
        )}
        {loading && <p role="status" style={{ margin: '8px 0 0', color: T.inkMuted, fontSize: 13 }}>Loading…</p>}
        {page.more && !loading && <Btn variant="ghost" onClick={loadMore}>Load more</Btn>}
      </Card>
    </>
  );
}
