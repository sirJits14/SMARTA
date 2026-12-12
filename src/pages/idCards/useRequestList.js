import { useCallback, useEffect, useRef, useState } from 'react';

// load(status) as state: { status, requests, truncated, loading, error, reload }. load is a module-level
// list call (listTempPassRequests, listQrReprintRequests), so it never changes between renders.
// A reload that is overtaken by a newer one (or a newer status) is ignored, so a slow answer never
// replaces a newer list. reload resolves to the fresh requests, or null when the load failed or was overtaken.
export function useRequestList(load, status, enabled = true) {
  const [state, setState] = useState({ status, requests: [], truncated: false, loading: enabled, error: null });
  const ticket = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++ticket.current;
    setState((s) => ({ ...(s.status === status ? s : { requests: [], truncated: false }), status, loading: true, error: null }));
    try {
      const result = await load(status);
      if (mine !== ticket.current) return null;
      const requests = result?.requests ?? [];
      setState({ status, requests, truncated: !!result?.truncated, loading: false, error: null });
      return requests;
    } catch (error) {
      if (mine === ticket.current) setState((s) => ({ ...s, loading: false, error }));
      return null;
    }
  }, [load, status]);
  useEffect(() => {
    if (!enabled) { ticket.current += 1; return; }
    reload();
  }, [enabled, reload]);
  // Rows of another status are never shown while the new ones load.
  const current = state.status === status ? state : { status, requests: [], truncated: false, loading: enabled, error: null };
  return { ...current, reload };
}
