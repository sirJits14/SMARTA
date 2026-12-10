// Approved temporary passes as printable A4 pages and one PDF (spec 2026-12-10). Everything stays in
// memory: the caller releases the pages, and only a file the adviser saves is kept.
import S from '../strings.js';
import { callable } from '../firebase.js';
import logoUrl from '../assets/bnhs_logo.png?url';
import { manilaDate } from '../../../shared/dates.js';
import { PASS_QR_OPTIONS, chunkSheets } from '../../../shared/tempPassCard.js';
import { signatureDataUrl } from '../../../shared/principalSignature.js';
import { loadPassFont } from '../../../shared/passFont/index.js';
import { createLimiter, photoDataUrl } from './studentPhoto.js';
import { blockerText } from './passRequests.js';
import { PAGE_PX, drawPage } from './passCanvas.js';
import { jpegPdf } from './jpegPdf.js';

const PHOTOS_AT_ONCE = 4;
const JPEG_QUALITY = 0.92;
// Reasons that mean the approval no longer holds; the rest are the same blockers as when requesting.
const ENDED = new Set(['replaced', 'not-approved', 'not-found']);
const leftOutText = (reason) => (ENDED.has(reason) ? S.passLeftEnded : blockerText(reason));

const openPasses = async (input) => (await callable('getApprovedTempPassesFn')(input)).data;
const fetchPhoto = async (studentId) => photoDataUrl((await callable('getStudentPhotoFn')({ studentId })).data?.photo);
const loadPicture = (src) => new Promise((resolve, reject) => {
  const picture = new Image();
  picture.onload = () => resolve(picture);
  picture.onerror = () => reject(new Error('A picture could not be loaded.'));
  picture.src = src;
});
async function qrPicture(code) {
  const { default: QRCode } = await import('qrcode');
  const canvas = document.createElement('canvas');
  await QRCode.toCanvas(canvas, code, PASS_QR_OPTIONS);
  return canvas;
}
// One canvas per page, emptied at once: phones allow little canvas memory.
function renderPage(cards) {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_PX.width;
  canvas.height = PAGE_PX.height;
  try {
    drawPage(canvas.getContext('2d'), cards);
  } catch (error) {
    canvas.width = 0; canvas.height = 0;
    throw error;
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0; canvas.height = 0;
      if (blob) resolve(blob); else reject(new Error('The page could not be drawn.'));
    }, 'image/jpeg', JPEG_QUALITY);
  });
}

// No learner name: the file may stay in a shared Downloads folder.
export function passPdfName(classLabel, now = new Date()) {
  const label = String(classLabel ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return ['temporary-passes', label, manilaDate(now)].filter(Boolean).join('-').concat('.pdf');
}

export const releasePages = (pages, revoke = (url) => URL.revokeObjectURL(url)) => (pages || []).forEach(({ url }) => revoke(url));

// requests: the ticked rows, [{ id, displayName }]. A learner whose photo is on record but cannot be
// loaded is left out and named, so a pass never prints without its photo by accident.
export async function makePassPages({ sectionId, classLabel, requests }, deps = {}) {
  const { open = openPasses, photo = fetchPhoto, load = loadPicture, qr = qrPicture, render = renderPage, font = loadPassFont,
    url = (blob) => URL.createObjectURL(blob), isCurrent = () => true } = deps;
  const names = new Map(requests.map((r) => [r.id, r.displayName]));
  // Opening passes is recorded, so what can fail without them comes first.
  const [logo] = await Promise.all([load(logoUrl), font()]);
  if (!isCurrent()) return undefined;
  const answer = await open({ sectionId, requestIds: requests.map((r) => r.id) });
  if (!isCurrent()) return undefined;
  const leftOut = answer.skipped.map(({ requestId, reason }) => ({ requestId, name: names.get(requestId) || '', text: leftOutText(reason) }));
  if (!answer.passes.length) return { pages: [], pdf: null, leftOut };

  const { principalName, principalTitle } = answer;
  const signature = answer.signature ? await load(signatureDataUrl(answer.signature)) : null;
  const limit = createLimiter(PHOTOS_AT_ONCE);
  const cards = await Promise.all(answer.passes.map((pass) => limit(async () => {
    let picture = null;
    if (pass.hasPhoto) {
      try {
        const src = await photo(pass.studentId);
        picture = src ? await load(src) : null;
      } catch { picture = null; }
      if (!picture) return { missing: pass.requestId };
    }
    return { pass: { ...pass, principalName, principalTitle, hasSignature: !!signature }, images: { logo, photo: picture, qr: await qr(pass.code), signature } };
  })));
  for (const { missing } of cards) if (missing) leftOut.push({ requestId: missing, name: names.get(missing) || '', text: S.passLeftPhoto });

  const blobs = [];
  for (const sheet of chunkSheets(cards.filter((card) => card.pass))) {
    if (!isCurrent()) return undefined;
    blobs.push(await render(sheet));
  }
  if (!isCurrent()) return undefined;
  if (!blobs.length) return { pages: [], pdf: null, leftOut };
  const files = await Promise.all(blobs.map(async (blob) => ({ ...PAGE_PX, bytes: new Uint8Array(await blob.arrayBuffer()) })));
  if (!isCurrent()) return undefined;
  return { pages: blobs.map((blob) => ({ url: url(blob) })), pdf: new File([jpegPdf(files)], passPdfName(classLabel), { type: 'application/pdf' }), leftOut };
}
