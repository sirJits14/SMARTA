import { useEffect, useState } from 'react';
import S from '../../strings.js';
import Icon from '../../components/Icon.jsx';

// The count on the Requests tile; anything above 9 reads "9+" so the badge stays small.
export const badgeText = (n) => (n > 9 ? '9+' : String(n));

// A tile's accessible name: its full name, which must contain the short label people see, so voice
// control ("tap QR reprint") still works. When it doesn't ("Temp pass"), lead with the label.
export const tileName = (label, full) => (full.toLowerCase().includes(label.toLowerCase()) ? full : `${label}: ${full}`);

// The Requests tile's accessible name: how many learner requests wait for approval, or past requests.
export const requestsName = (waiting) => (waiting > 0 ? `${S.tileRequests}, ${waiting} ${S.requestsTileWaiting}` : S.requestsPast);

function Tile({ icon, label, name, onClick, off = false, badge = '' }) {
  return (
    <button type="button" className={off ? 'class-tile class-tile--off' : 'class-tile'} aria-label={name}
      aria-disabled={off ? 'true' : undefined} onClick={onClick}>
      <span className="class-tile-icon">
        <Icon name={icon} size={22} />
        {badge && <span className="class-tile-badge" aria-hidden="true">{badge}</span>}
      </span>
      <span className="class-tile-label">{label}</span>
    </button>
  );
}

// The Class tab's options, under the summary card: one row of equal icon tiles. A tile appears only when
// its handler is given. With `sf2Hint`, the SF2 tile stays in place, dimmed, and a tap shows the hint
// under the strip. The Requests tile appears while there are learner requests; its badge counts the
// ones waiting for approval.
export default function ClassActions({ onAddLearner, onPhotos, onPassRequest, onQrReprint, onSf2, sf2Hint = '', requestTotal = 0, requestWaiting = 0, onOpenRequests }) {
  const [showReason, setShowReason] = useState(false);
  useEffect(() => { if (!sf2Hint) setShowReason(false); }, [sf2Hint]);

  const tiles = [
    onAddLearner && { key: 'add', icon: 'plusSquare', label: S.tileAddLearner, full: S.addLearnerButton, onClick: onAddLearner },
    onPhotos && { key: 'photos', icon: 'camera', label: S.tilePhotos, full: S.photosButton, onClick: onPhotos },
    onPassRequest && { key: 'pass', icon: 'idCard', label: S.tilePass, full: S.passRequestButton, onClick: onPassRequest },
    onQrReprint && { key: 'qr', icon: 'qr', label: S.tileQr, full: S.qrRequestButton, onClick: onQrReprint },
    onSf2 && { key: 'sf2', icon: 'download', label: S.tileSf2, full: S.sf2Button, off: Boolean(sf2Hint), onClick: sf2Hint ? () => setShowReason(true) : onSf2 },
  ].filter(Boolean);
  const requestsTile = requestTotal > 0 && (
    <Tile key="requests" icon="inbox" label={S.tileRequests} name={requestsName(requestWaiting)} onClick={onOpenRequests}
      badge={requestWaiting > 0 ? badgeText(requestWaiting) : ''} />
  );
  const count = tiles.length + (requestsTile ? 1 : 0);
  if (count === 0) return null;

  return (
    <div className="class-actions">
      <div className="class-tiles" role="group" aria-label={S.classActions} style={{ '--tiles': count }}>
        {tiles.map((t) => <Tile key={t.key} icon={t.icon} label={t.label} name={tileName(t.label, t.full)} off={t.off} onClick={t.onClick} />)}
        {requestsTile}
      </div>
      {onSf2 && sf2Hint && <p className="class-actions-reason" role="status">{showReason ? sf2Hint : ''}</p>}
    </div>
  );
}
