// Poppins for the temporary pass, bundled with both apps so every device prints the same card.
// Browser only: scripts/syncShared.mjs leaves this folder out of the functions.
import { PASS_FONT } from '../tempPassCard.js';
import regular from './poppins-400.woff2?url';
import semibold from './poppins-600.woff2?url';
import bold from './poppins-700.woff2?url';

const FILES = [['400', regular], ['600', semibold], ['700', bold]];
let loading = null;

async function load({ Face = globalThis.FontFace, fonts = globalThis.document?.fonts, timeoutMs = 20000 }) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The pass font did not load in time.')), timeoutMs); });
  try {
    const faces = await Promise.race([late, Promise.all(FILES.map(([weight, url]) => new Face(PASS_FONT, `url("${url}") format("woff2")`, { weight }).load()))]);
    faces.forEach((face) => fonts.add(face));
  } finally { clearTimeout(timer); }
}

// Resolves once the card can be drawn. Loaded once; a failure is reported and the next call tries again.
export function loadPassFont(deps = {}) {
  loading ??= load(deps).catch((error) => { loading = null; throw error; });
  return loading;
}
