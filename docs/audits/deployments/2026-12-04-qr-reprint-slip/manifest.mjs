// Pins the exact prepared files. node manifest.mjs write  -> manifest.json ; node manifest.mjs check <name>
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const TARGETS = {  indexes: ['indexes/firestore.indexes.json', 'indexes/firebase.json'],  functions: ['functions/backend/functions/index.js', 'functions/backend/functions/src', 'functions/backend/shared', 'functions/firebase.json'],  sims: ['sims/tree/sims/dist-tree', 'sims/firebase.json', 'sims/.firebaserc'],};
const ALIAS = {};
const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((n) => walk(join(p, n))) : [p]);
const hashes = (name) => Object.fromEntries(TARGETS[name].flatMap((t) => walk(join(here, t)))
  .map((p) => [relative(here, p).replaceAll('\\', '/'), createHash('sha256').update(readFileSync(p)).digest('hex')])
  .sort(([a], [b]) => a.localeCompare(b)));
const file = join(here, 'manifest.json');
const [mode, requested] = process.argv.slice(2);
const name = ALIAS[requested] ?? requested;
if (mode === 'write') {
  if (existsSync(file)) throw new Error('manifest.json exists; delete it only when preparing the release again.');
  writeFileSync(file, JSON.stringify(Object.fromEntries(Object.keys(TARGETS).map((n) => [n, hashes(n)])), null, 1) + '\n');
  console.log('wrote manifest.json');
} else if (mode === 'check' && TARGETS[name]) {
  const want = JSON.parse(readFileSync(file, 'utf8'))[name];
  const have = hashes(name);
  const bad = [...new Set([...Object.keys(want), ...Object.keys(have)])].filter((k) => want[k] !== have[k]);
  console.log(bad.length ? `CHANGED since preparation: ${bad.slice(0, 10).join(', ')}` : `${Object.keys(have).length} prepared files unchanged`);
  process.exit(bad.length ? 1 : 0);
} else throw new Error('usage: manifest.mjs write | check <indexes|functions|sims>');
