import { Btn, Card, EmptyState } from '../../components/ui.jsx';
import { T } from '../../styles.js';

// Parts every request tab shares (spec 2026-12-12).
export const requestDate = (ms) => new Date(ms).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });

// The error, loading and empty states of a request list; otherwise the table (children) in a card.
// list: { requests, loading, error, reload }. empty: [title, hint].
export function RequestListState({ list, empty, children }) {
  if (list.error) {
    return (
      <Card style={{ padding: 20, marginBottom: 16 }}>
        <p role="alert" className="sims-feedback">Could not load the requests. Please try again.</p>
        <Btn onClick={() => list.reload?.()}>Try again</Btn>
      </Card>
    );
  }
  if (list.loading && list.requests.length === 0) {
    return (
      <div className="sims-loading" role="status"><span className="sims-sr-only">Loading requests…</span>
        <div className="sims-skeleton" aria-hidden="true"><span /><span /><span /></div></div>
    );
  }
  if (list.requests.length === 0) return <Card style={{ padding: 20, marginBottom: 16 }}><EmptyState title={empty[0]} hint={empty[1]} /></Card>;
  return <Card style={{ marginBottom: 16 }}>{children}</Card>;
}

// filters: [[key, label]].
export function StatusFilter({ filters, value, onChange, disabled = false }) {
  return (
    <div role="group" aria-label="Show requests" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {filters.map(([key, label]) => (
        <Btn key={key} variant={value === key ? 'solid' : 'ghost'} aria-pressed={value === key} disabled={disabled}
          onClick={() => onChange(key)}>{label}</Btn>
      ))}
    </div>
  );
}

export function TruncatedNote({ list }) {
  if (!list?.truncated) return null;
  return <p style={{ margin: '10px 0 0', fontSize: 13, color: T.inkMuted }}>Only the first 200 requests are shown.</p>;
}
