// Hash-normalised comparison of two built folders. node diff-dist.mjs <baselineDist> <newDist>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const [a, b] = process.argv.slice(2);
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const HASH = /([A-Za-z0-9_]+)-[A-Za-z0-9_-]{8}(\.(?:js|css|png|svg|woff2?|webp))/g;
const norm = (s) => s.replace(HASH, '$1-HASH$2');
const load = (d) => new Map(walk(d).map((p) => [
  norm(relative(d, p).split(sep).join('/')),
  norm(readFileSync(p, 'utf8')),
]));
const A = load(a);
const B = load(b);
const names = new Set([...A.keys(), ...B.keys()]);
let same = 0;
const diff = [];
for (const n of [...names].sort()) {
  if (!A.has(n)) diff.push(`only in new: ${n}`);
  else if (!B.has(n)) diff.push(`only in baseline: ${n}`);
  else if (A.get(n) === B.get(n)) same++;
  else {
    const x = A.get(n);
    const y = B.get(n);
    let i = 0;
    while (i < x.length && x[i] === y[i]) i++;
    let j = 0;
    while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
    diff.push(`changed: ${n}  (baseline ${x.length}B, new ${y.length}B, differing span ${x.length - i - j}B -> ${y.length - i - j}B)`);
  }
}
console.log(`${same} identical, ${diff.length} different`);
diff.forEach((d) => console.log('  ' + d));
