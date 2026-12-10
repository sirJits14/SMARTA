// A PDF whose A4 pages are each one JPEG (spec 2026-12-10). The pages are already drawn, so the file only
// has to wrap them: a few fixed objects, no library.
const A4 = '595.28 841.89';
const [A4_W, A4_H] = A4.split(' ');
const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));

// pages: [{ bytes, width, height }], bytes being the RGB JPEG and width × height its pixels.
export function jpegPdf(pages) {
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (part) => {
    const bytes = typeof part === 'string' ? ascii(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  // Objects are written in number order, so offsets[i] belongs to object i + 1.
  const object = (dictionary, stream) => {
    offsets.push(length);
    push(`${offsets.length} 0 obj\n<< ${dictionary} >>\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const pageId = (i) => 3 + i * 3;

  push('%PDF-1.7\n');
  push(Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a)); // marks the file as binary
  // PrintScaling None: viewers that follow it print at 100%, so a card keeps its size.
  object('/Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >>');
  object(`/Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}]`);
  pages.forEach(({ bytes, width, height }, i) => {
    const content = `q ${A4_W} 0 0 ${A4_H} 0 0 cm /Page Do Q`;
    object(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4}] /Contents ${pageId(i) + 1} 0 R /Resources << /XObject << /Page ${pageId(i) + 2} 0 R >> >>`);
    object(`/Length ${content.length}`, ascii(content));
    object(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} `, bytes);
  });
  const xref = length;
  push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f\r\n`);
  for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n\r\n`);
  push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) { file.set(part, at); at += part.length; }
  return file;
}
