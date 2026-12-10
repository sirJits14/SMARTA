import { describe, expect, it } from 'vitest';
import { SIGNATURE_MAX_BYTES, samePrincipal, signatureBytesError, signatureDataUrl, signatureStatus, usableSignature } from './principalSignature.js';

// The start of a PNG: its mark, then the size.
const png = (width, height, length = 200) => {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

describe('signatureBytesError', () => {
  it('accepts a PNG up to the limits', () => {
    expect(signatureBytesError(png(1000, 600))).toBe('');
    expect(signatureBytesError(png(10, 10, SIGNATURE_MAX_BYTES))).toBe('');
  });
  it.each([
    ['too many bytes', png(10, 10, SIGNATURE_MAX_BYTES + 1)], ['too wide', png(1001, 10)], ['too tall', png(10, 601)],
    ['no width', png(0, 10)], ['a JPEG', new Uint8Array([0xff, 0xd8, 0xff, ...Array(60).fill(0)])], ['nothing', new Uint8Array(0)],
    ['a cut-off PNG', png(10, 10).slice(0, 20)],
  ])('refuses %s', (_, bytes) => { expect(signatureBytesError(bytes)).not.toBe(''); });
});

describe('whose signature it is', () => {
  it('ignores case and extra spaces, and never matches a blank name', () => {
    expect(samePrincipal(' Maria  Santos ', 'MARIA SANTOS')).toBe(true);
    expect(samePrincipal('Maria Santos', 'Mario Santos')).toBe(false);
    expect(samePrincipal('', '')).toBe(false);
    expect(samePrincipal(undefined, undefined)).toBe(false);
  });
  it('is usable only for the principal it was uploaded for', () => {
    const record = { png: 'QUJD', principalName: 'Maria Santos' };
    expect([signatureStatus(record, 'MARIA SANTOS'), usableSignature(record, 'MARIA SANTOS')]).toEqual(['ready', 'QUJD']);
    expect([signatureStatus(record, 'Jose Reyes'), usableSignature(record, 'Jose Reyes')]).toEqual(['name-changed', null]);
    expect([signatureStatus(undefined, 'Maria Santos'), usableSignature(undefined, 'Maria Santos')]).toEqual(['none', null]);
  });
});

it('makes a data URL, or nothing', () => {
  expect(signatureDataUrl('QUJD')).toBe('data:image/png;base64,QUJD');
  expect(signatureDataUrl(null)).toBe('');
});
