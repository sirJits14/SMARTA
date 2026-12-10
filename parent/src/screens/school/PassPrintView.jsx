import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import S from '../../strings.js';
import { schoolError } from '../../lib/school.js';
import { saveWithFallback } from '../../lib/sf2.js';
import { startPrinting } from '../../lib/printRoot.js';
import { pageCount, readyPasses } from '../../lib/passRequests.js';
import { makePassPages, releasePages } from '../../lib/passPages.js';
import { MAX_PENDING_PASS_REQUESTS } from '../../../../shared/tempPassRequests.js';
import { Banner, Btn } from '../../components/ui.jsx';

export const PASS_PRINTING = 'pass-printing';
// The page pictures already hold the margins.
const PAGE_RULE = '@page { size: A4 portrait; margin: 0; }';

export function pagesText(n) {
  const pages = pageCount(n);
  return (n === 1 ? S.passReadyPagesOne : pages === 1 ? S.passReadyPagesSingle : S.passReadyPagesMany).replace('{n}', n).replace('{pages}', pages);
}

// The approved passes and what the choice makes. Kept apart from the view so it renders on its own in tests.
export function PassReadyList({ ready, picked, busy, error, onToggle, onToggleAll, onMake }) {
  if (ready.length === 0) return <p className="class-note">{S.passReadyEmpty}</p>;
  const count = ready.filter((r) => picked.has(r.id)).length;
  const most = Math.min(ready.length, MAX_PENDING_PASS_REQUESTS);
  const full = count >= MAX_PENDING_PASS_REQUESTS;
  return (
    <>
      <Banner>{S.passReadyHint}</Banner>
      <button type="button" className="class-link" disabled={busy} onClick={onToggleAll}>{count === most ? S.passReadyClear : S.passReadySelectAll}</button>
      <ul className="pass-list" aria-label={S.passReadyTab}>
        {ready.map(({ id, displayName, hasPhoto }) => (
          <li key={id} className="pass-row">
            <label className="pass-pick">
              <input type="checkbox" checked={picked.has(id)} disabled={busy || (full && !picked.has(id))} onChange={() => onToggle(id)} />
              <span className="photo-row-body"><span className="photo-row-name">{displayName}</span></span>
              {!hasPhoto && <span className="class-chip class-chip--withdrawn">{S.passRequestNoPhoto}</span>}
            </label>
          </li>
        ))}
      </ul>
      {error && <Banner tone="danger">{error}</Banner>}
      {full && ready.length > MAX_PENDING_PASS_REQUESTS && <Banner>{S.passReadyMax.replace('{n}', MAX_PENDING_PASS_REQUESTS)}</Banner>}
      {count > 0 && <p className="class-note" role="status">{pagesText(count)}</p>}
      <Btn disabled={busy || count === 0} onClick={onMake} style={{ width: '100%' }}>{busy ? S.passPagesMaking : S.passPagesMake}</Btn>
    </>
  );
}

// Save and Print are separate taps from Make pages: phones allow sharing and printing only right after a tap.
export function PassPagesResult({ made, printReady, busy, message, onSave, onPrint }) {
  return (
    <div className="pass-pages">
      {made.leftOut.length > 0 && (
        <div role="alert" className="p-banner p-banner--warn pass-skipped">
          <span>{S.passLeftTitle}</span>
          <ul>{made.leftOut.map((l) => <li key={l.requestId}>{`${l.name}: ${l.text}`}</li>)}</ul>
        </div>
      )}
      {made.pages.length > 0 && (
        <>
          <Banner>{S.passPagesDone}</Banner>
          <div className="pass-previews">{made.pages.map(({ url }, i) => <img key={url} src={url} alt={`Page ${i + 1}`} />)}</div>
          <p className="class-note">{S.passPagesSize}</p>
          {message && <p className="class-note" role="status">{message}</p>}
          <div className="pass-pages-actions">
            <Btn disabled={busy} onClick={onSave}>{S.passPagesSave}</Btn>
            <Btn variant="ghost" disabled={busy || !printReady} onClick={onPrint}>{S.passPagesPrint}</Btn>
          </div>
        </>
      )}
    </div>
  );
}

// Approved temporary passes as a PDF or on the adviser's printer (spec 2026-12-10). Pages live only while
// this view shows this choice: changing it, leaving the view or losing an approval discards them.
export default function PassPrintView({ sectionId, classLabel, requests, learners }) {
  const ready = useMemo(() => readyPasses(requests, learners), [requests, learners]);
  const [picked, setPicked] = useState(() => new Set());
  const selected = useMemo(() => ready.filter((r) => picked.has(r.id)), [ready, picked]);
  const choice = selected.map((r) => r.id).join(',');
  const [made, setMade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loaded, setLoaded] = useState(0); // print pictures the browser has ready
  const run = useRef(0);
  const lock = useRef(false);

  // A run started for another choice (or a view since closed) is dropped when it finishes.
  useEffect(() => () => { run.current += 1; setMade(null); setError(''); setMessage(''); }, [choice]);
  useEffect(() => () => releasePages(made?.pages), [made]);
  const printing = Boolean(made?.pages.length);
  useEffect(() => (printing ? startPrinting(document, PASS_PRINTING, PAGE_RULE) : undefined), [printing]);

  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const toggleAll = () => {
    const all = ready.slice(0, MAX_PENDING_PASS_REQUESTS).map((r) => r.id);
    setPicked(selected.length === all.length ? new Set() : new Set(all));
  };
  const make = async () => {
    if (lock.current || !selected.length) return;
    lock.current = true;
    const mine = ++run.current;
    const isCurrent = () => mine === run.current;
    setBusy(true); setMade(null); setLoaded(0); setError(''); setMessage('');
    try {
      const result = await makePassPages({ sectionId, classLabel, requests: selected }, { isCurrent });
      if (result && isCurrent()) setMade(result); else releasePages(result?.pages);
    } catch (e) { if (isCurrent()) setError(schoolError(e, S.passPagesFailed)); }
    finally { lock.current = false; setBusy(false); }
  };
  const save = async () => {
    if (lock.current || !made?.pdf) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const outcome = await saveWithFallback(made.pdf);
      if (outcome === 'shared' || outcome === 'downloaded') setMessage(S.passPagesSaved);
    } catch { setMessage(S.passPagesSaveFailed); }
    finally { lock.current = false; setBusy(false); }
  };

  return (
    <>
      <PassReadyList ready={ready} picked={picked} busy={busy} error={error} onToggle={toggle} onToggleAll={toggleAll} onMake={make} />
      {made && <PassPagesResult made={made} printReady={loaded >= made.pages.length} busy={busy} message={message} onSave={save} onPrint={() => window.print()} />}
      {printing && createPortal(
        <div className="pass-print-root">
          {made.pages.map(({ url }) => <div key={url} className="pass-print-page"><img src={url} alt="" onLoad={() => setLoaded((n) => n + 1)} /></div>)}
        </div>, document.body)}
    </>
  );
}
