// node norm-diff.mjs <oldDist> <newDist>: compares two builds with hashes stripped from file names and contents.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const strip = (s) => s.replace(/-[A-Za-z0-9_-]{8}\.(js|css)/g, '-H.$1');
const load = (root) => new Map(walk(root).map((f) => [strip(relative(root, f).split(sep).join('/')), strip(readFileSync(f, 'latin1'))]));
const [a, b] = process.argv.slice(2).map(load);
let same = 0;
for (const k of a.keys()) if (!b.has(k)) console.log('removed ', k);
for (const k of b.keys()) if (!a.has(k)) console.log('added   ', k);
for (const [k, v] of b) if (a.has(k)) { if (a.get(k) === v) same += 1; else console.log('changed ', k); }
console.log(`${same} identical, old ${a.size} files, new ${b.size} files`);
