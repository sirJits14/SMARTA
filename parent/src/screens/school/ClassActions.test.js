import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import S from '../../strings.js';
import ClassActions, { badgeText, requestsName, tileName } from './ClassActions.jsx';

const render = (props) => renderToStaticMarkup(createElement(ClassActions, props));
const all = { onAddLearner() {}, onPhotos() {}, onPassRequest() {}, onQrReprint() {}, onSf2() {} };

describe('ClassActions helpers', () => {
  it('caps the badge at 9+', () => {
    expect(badgeText(1)).toBe('1');
    expect(badgeText(9)).toBe('9');
    expect(badgeText(10)).toBe('9+');
  });
  it('keeps the full name when it already contains the visible label, else leads with the label', () => {
    expect(tileName('QR reprint', 'Request QR reprint')).toBe('Request QR reprint');
    expect(tileName('Photos', 'Learner photos')).toBe('Learner photos');
    expect(tileName('Temp pass', 'Request temporary pass')).toBe('Temp pass: Request temporary pass');
  });
  it('names the Requests tile by what is waiting', () => {
    expect(requestsName(1)).toBe('Requests, 1 waiting for approval');
    expect(requestsName(12)).toBe('Requests, 12 waiting for approval');
    expect(requestsName(0)).toBe(S.requestsPast);
  });
});

describe('ClassActions', () => {
  it('shows nothing when no action is available', () => {
    expect(render({})).toBe('');
  });
  it('shows every tile in order with short labels and full accessible names', () => {
    const html = render(all);
    expect(html).toContain(`aria-label="${S.classActions}"`);
    const labels = [S.tileAddLearner, S.tilePhotos, S.tilePass, S.tileQr, S.tileSf2].map((l) => html.indexOf(`>${l}<`));
    expect(labels.every((i) => i > -1)).toBe(true);
    expect([...labels].sort((a, b) => a - b)).toEqual(labels);
    for (const name of [S.addLearnerButton, S.photosButton, `${S.tilePass}: ${S.passRequestButton}`, S.qrRequestButton, S.sf2Button])
      expect(html).toContain(`aria-label="${name}"`);
    expect(html).toContain('--tiles:5');
    expect(html).not.toContain('p-btn');
  });
  it('shows a tile only when its handler is given', () => {
    const html = render({ onPhotos() {} });
    expect(html).toContain(`>${S.tilePhotos}<`);
    expect(html).not.toContain(`>${S.tileAddLearner}<`);
    expect(html).not.toContain(`>${S.tileQr}<`);
    expect(html).toContain('--tiles:1');
    expect(render({ onPassRequest() {} })).not.toContain(S.qrRequestButton);
  });
  it('gives Temp pass and QR reprint different icons', () => {
    const pass = render({ onPassRequest() {} });
    const qr = render({ onQrReprint() {} });
    expect(pass.slice(pass.indexOf('<svg'))).not.toEqual(qr.slice(qr.indexOf('<svg')));
  });
  it('dims SF2 without disabling it while there is a hint, and keeps the reason hidden until tapped', () => {
    const html = render({ onSf2() {}, sf2Hint: S.sf2NoLearners });
    expect(html).toContain('class-tile class-tile--off');
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('role="status"');
    expect(html).not.toContain(S.sf2NoLearners);
  });
  it('leaves SF2 plain and adds no status line without a hint', () => {
    const html = render({ onSf2() {} });
    expect(html).not.toContain('class-tile--off');
    expect(html).not.toContain('aria-disabled');
    expect(html).not.toContain('role="status"');
  });
  it('adds a Requests tile with a badge while requests are waiting', () => {
    const html = render({ ...all, requestTotal: 3, requestWaiting: 2, onOpenRequests() {} });
    expect(html).toContain(`aria-label="${S.tileRequests}, 2 ${S.requestsTileWaiting}"`);
    expect(html).toContain('class-tile-badge');
    expect(html).toContain('>2<');
    expect(html).toContain('--tiles:6');
    expect(html.indexOf(`>${S.tileSf2}<`)).toBeLessThan(html.indexOf(`>${S.tileRequests}<`));
  });
  it('caps the badge at 9+', () => {
    expect(render({ requestTotal: 12, requestWaiting: 12, onOpenRequests() {} })).toContain('>9+<');
  });
  it('keeps the Requests tile without a badge once all are decided, and hides it with no requests', () => {
    const past = render({ requestTotal: 2, requestWaiting: 0, onOpenRequests() {} });
    expect(past).toContain(`aria-label="${S.requestsPast}"`);
    expect(past).not.toContain('class-tile-badge');
    expect(render({ onAddLearner() {}, requestTotal: 0 })).not.toContain(`>${S.tileRequests}<`);
  });
});
