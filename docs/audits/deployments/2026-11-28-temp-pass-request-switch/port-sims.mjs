// Copies the LIVE SIMS release tree (2026-11-28 temp-pass-requests tree) and ports the adviser request switch
// (PR #111) onto it. Run from the worktree root: node .superpowers/releases/temp-pass-request-switch/sims/port-sims.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const base = resolve(root, '.superpowers/releases/temp-pass-requests/sims/tree');
const out = join(here, 'tree');
if (existsSync(out)) throw new Error('tree/ already exists; remove its node_modules junction with .Delete() before deleting it.');
const FROM = '191e348';   // master the live tree was ported from
const TO = 'c85657f';     // merged PR #111
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
const lf = (s) => s.replace(/\r\n/g, '\n');

const skip = new Set(['node_modules', 'dist-baseline', 'dist-new', 'dist', 'dist-tree']);
cpSync(join(base, 'sims'), join(out, 'sims'), { recursive: true,
  filter: (p) => !relative(join(base, 'sims'), p).split(sep).some((part) => skip.has(part) || part === '.env') });
cpSync(join(base, '.firebaserc'), join(out, '.firebaserc'));
const app = join(out, 'sims');

const report = { copied: [], added: [] };
for (const path of git('diff', '--name-only', FROM, TO, '--', 'src', 'shared').trim().split('\n')) {
  let existed = true;
  try { git('cat-file', '-e', `${FROM}:${path}`); } catch { existed = false; }
  const target = join(app, path);
  if (existed) {
    // Every changed file must still be exactly the source it was ported from; anything else needs a hand port.
    if (!existsSync(target) || lf(readFileSync(target, 'utf8')) !== lf(git('show', `${FROM}:${path}`))) throw new Error(`${path} differs from ${FROM} in the live tree`);
    report.copied.push(path);
  } else {
    if (existsSync(target)) throw new Error(`${path} is new in the feature but already in the live tree`);
    report.added.push(path);
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, lf(git('show', `${TO}:${path}`)));
}
writeFileSync(join(here, 'port-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`copied ${report.copied.length}, added ${report.added.length}`);
