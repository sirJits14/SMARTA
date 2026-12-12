import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RequestListState, StatusFilter, TruncatedNote, requestDate } from './RequestParts.jsx';

const h = React.createElement;
const list = (over = {}) => ({ requests: [{ id: '1' }], truncated: false, loading: false, error: null, reload() {}, ...over });
const state = (over) => renderToStaticMarkup(h(RequestListState, { list: list(over), empty: ['Nothing here', 'Rows appear here.'] }, h('table', null, 'TABLE')));

describe('request parts', () => {
  it('writes the request date as the Philippines does', () => {
    expect(requestDate(Date.UTC(2026, 11, 4, 4))).toBe('Dec 4, 2026');
  });
  it('shows the table, the empty state, loading or the error', () => {
    expect(state()).toContain('TABLE');
    const empty = state({ requests: [] });
    expect(empty).toContain('Nothing here');
    expect(empty).toContain('Rows appear here.');
    expect(empty).not.toContain('TABLE');
    expect(state({ requests: [], loading: true })).toContain('Loading requests…');
    // Rows already shown stay while a reload runs.
    expect(state({ loading: true })).toContain('TABLE');
    const failed = state({ error: new Error('x') });
    expect(failed).toContain('Could not load the requests. Please try again.');
    expect(failed).toContain('>Try again</button>');
  });
  it('says when only the first 200 are shown', () => {
    expect(renderToStaticMarkup(h(TruncatedNote, { list: list() }))).toBe('');
    expect(renderToStaticMarkup(h(TruncatedNote, { list: list({ truncated: true }) }))).toContain('Only the first 200 requests are shown.');
  });
  it('marks the chosen status', () => {
    const html = renderToStaticMarkup(h(StatusFilter, { filters: [['printed', 'Printed'], ['declined', 'Declined']], value: 'declined', onChange() {} }));
    expect(html).toContain('aria-label="Show requests"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Declined</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Printed</);
  });
});
