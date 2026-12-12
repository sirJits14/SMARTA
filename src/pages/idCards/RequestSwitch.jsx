import { useState } from 'react';
import { Btn } from '../../components/ui.jsx';
import { setPassRequestsEnabled } from '../../data/settings.js';
import { passRequestsOpen } from '../../../shared/tempPassRequests.js';
import { isAdmin } from '../../lib/access.js';
import { T } from '../../styles.js';

export async function saveSwitch(open, { setBusy, setFailed }) {
  setBusy(true);
  setFailed(false);
  try { await setPassRequestsEnabled(!open); }
  catch { setFailed(true); }
  finally { setBusy(false); }
}

// Whether class advisers can send new requests. Everyone on the Temporary pass tabs sees the state;
// administrators change it. Waiting requests can be handled either way.
export default function RequestSwitch({ me, settings, loading, error }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (loading || error) return null;
  const open = passRequestsOpen(settings);
  return (
    <section aria-label="Adviser pass requests" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingBottom: 12, marginBottom: 12, borderBottom: `1px solid ${T.border}` }}>
      <div>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{`Adviser requests: ${open ? 'On' : 'Off'}`}</p>
        {!open && <p style={{ margin: '4px 0 0', fontSize: 13, color: T.inkMuted }}>Advisers cannot send new requests. Waiting requests can still be printed.</p>}
        {failed && <p role="alert" className="sims-feedback">Could not save the change. Please try again.</p>}
      </div>
      {isAdmin(me) && (
        <Btn variant={open ? 'ghost-danger' : 'solid'} disabled={busy} onClick={() => saveSwitch(open, { setBusy, setFailed })}>
          {open ? 'Disable requests' : 'Enable requests'}
        </Btn>
      )}
    </section>
  );
}
