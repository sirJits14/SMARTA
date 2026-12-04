import { useCallback, useEffect, useRef, useState } from 'react';
import { callable } from '../firebase.js';
import { schoolError } from '../lib/school.js';

// One class's learners and the adviser's QR reprint requests. `learners` and `requests` are null until
// the answer for this class arrives; a slower, older answer never replaces a newer one.
export function useQrReprints(sectionId) {
  const [state, setState] = useState({ learners: null, requests: null, loading: true, error: '' });
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    setState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const { data } = await callable('getQrReprintRequestsFn')({ sectionId });
      if (request === sequence.current) setState({ learners: data.learners, requests: data.requests, loading: false, error: '' });
    } catch (e) {
      if (request === sequence.current) setState((current) => ({ ...current, loading: false, error: schoolError(e) }));
    }
  }, [sectionId]);
  useEffect(() => { load(); return () => { ++sequence.current; }; }, [load]);
  return { ...state, refresh: load };
}
