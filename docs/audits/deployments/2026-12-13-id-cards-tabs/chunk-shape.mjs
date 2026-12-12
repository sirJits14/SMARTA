// Second check for chunks chunk-compare.mjs flags: ignores the preload list, imports and minified names,
// and keeps every string, property name and operator.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const [a, b, ...names] = process.argv.slice(2);
const load = (d, n) => readFileSync(join(d, readdirSync(d).find((f) => f.startsWith(`${n}-`) && f.endsWith('.js'))), 'utf8')
  .replace(/__vite__mapDeps=\(i,m=__vite__mapDeps.*?\)=>i\.map\(i=>d\[i\]\);/s, '')
  .replace(/__vite__mapDeps\(\[[\d,]*\]\)/g, '__deps')
  .replace(/import\{[^}]*\}from["'`]\.\/[^"'`]+["'`];/g, '')
  .replace(/-[A-Za-z0-9_-]{8}\.(js|css|png)/g, '.$1')
  .replace(/(?<![\w$.])(?!(?:if|in|of|do|for|new|let|var|try)\b)[A-Za-z_$][\w$]{0,3}(?![\w$])(?!\s*:)/g, '_');
for (const n of names) {
  const x = load(a, n), y = load(b, n);
  if (x === y) { console.log(`same shape ${n}`); continue; }
  let i = 0; while (x[i] === y[i]) i++;
  console.log(`DIFFERENT  ${n} (${x.length} vs ${y.length} chars) at ${i}\n   old: ${x.slice(i - 100, i + 120)}\n   new: ${y.slice(i - 100, i + 120)}`);
}
