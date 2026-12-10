// The principal's signature on temporary passes (spec 2026-12-10 new layout), shared by SIMS, the Parent App
// and Functions. The picture is kept in settings/principal_signature, which no client can read.
export const SIGNATURE_MAX_BYTES = 100 * 1024;
export const SIGNATURE_MAX = { width: 1000, height: 600 };
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];

const plain = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
export const samePrincipal = (a, b) => plain(a) !== '' && plain(a) === plain(b);

// record: the stored document. A signature never prints above another person's name.
export function signatureStatus(record, principalName) {
  if (!record?.png) return 'none';
  return samePrincipal(record.principalName, principalName) ? 'ready' : 'name-changed';
}
export const usableSignature = (record, principalName) => (signatureStatus(record, principalName) === 'ready' ? record.png : null);
export const signatureDataUrl = (base64) => (base64 ? `data:image/png;base64,${base64}` : '');

const number = (bytes, at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
export function signatureBytesError(bytes) {
  if (bytes.length > SIGNATURE_MAX_BYTES) return 'The signature must be 100 KB or smaller.';
  if (bytes.length < 33 || PNG_START.some((value, i) => bytes[i] !== value)) return 'The signature must be a PNG image.';
  const width = number(bytes, 16);
  const height = number(bytes, 20);
  if (!width || !height || width > SIGNATURE_MAX.width || height > SIGNATURE_MAX.height) return 'The signature must be at most 1000 × 600 pixels.';
  return '';
}
