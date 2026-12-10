import { describe, expect, it } from 'vitest';
import { jpegPdf } from './jpegPdf.js';

const page = (fill, length = 50) => ({ bytes: new Uint8Array(length).fill(fill), width: 2480, height: 3508 });
const latin1 = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

describe('jpegPdf', () => {
  it('makes one A4 page per picture, filled by it, and asks viewers not to scale', () => {
    const text = latin1(jpegPdf([page(1), page(2), page(3)]));
    expect(text.startsWith('%PDF-1.7\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('/Count 3');
    expect(text.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g)).toHaveLength(3);
    expect(text.match(/595\.28 0 0 841\.89 0 0 cm/g)).toHaveLength(3);
    expect(text).toContain('/PrintScaling /None');
  });
  it('keeps the JPEG bytes untouched, with their exact length', () => {
    const bytes = jpegPdf([page(0xd8, 77)]);
    const text = latin1(bytes);
    expect(text).toContain('/Filter /DCTDecode /Length 77 ');
    const at = text.indexOf('stream\n', text.indexOf('/DCTDecode')) + 'stream\n'.length;
    expect([...bytes.slice(at, at + 77)]).toEqual(Array(77).fill(0xd8));
    expect(text.slice(at + 77, at + 88)).toBe('\nendstream\n');
  });
  it('points the cross-reference table at every object', () => {
    const text = latin1(jpegPdf([page(1), page(2)]));
    const start = Number(text.match(/startxref\n(\d+)\n/)[1]);
    expect(text.slice(start, start + 5)).toBe('xref\n');
    const entries = [...text.slice(start).matchAll(/(\d{10}) (\d{5}) ([nf])\r\n/g)];
    expect(entries).toHaveLength(9); // the free entry, catalog, page tree, and three objects per page
    entries.slice(1).forEach(([, offset], i) => expect(text.slice(Number(offset)).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
    expect(text).toContain('/Size 9 ');
  });
});
