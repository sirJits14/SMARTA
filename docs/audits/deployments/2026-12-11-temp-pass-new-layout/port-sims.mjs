// Copies the LIVE SIMS release tree (2026-12-07 kiosk-sort tree, live version 5791629c536d0066) and ports the
// adviser pass printing changes (PR #134) onto it. Run from the worktree root:
//   node .superpowers/releases/adviser-pass-printing/sims/port-sims.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const base = join(root, '.superpowers/releases/adviser-pass-printing/sims/tree');
const out = join(here, 'tree');
if (existsSync(out)) throw new Error('tree/ already exists; remove its node_modules junction with .Delete() before deleting it.');
const FROM = 'ca19d54';   // master just before the feature
const TO = '37ff380';     // merged PR #136
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
const BINARY = /\.(woff2|png|gif|xlsx)$/;
const gitBytes = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
const lf = (s) => s.replace(/\r\n/g, '\n');

const skip = new Set(['node_modules', 'dist-baseline', 'dist-new', 'dist', 'dist-tree', 'dist-base']);
cpSync(join(base, 'sims'), join(out, 'sims'), { recursive: true,
  filter: (p) => !relative(join(base, 'sims'), p).split(sep).some((part) => skip.has(part) || part === '.env') });
const app = join(out, 'sims');
const read = (p) => lf(readFileSync(join(app, p), 'utf8'));
const write = (p, s) => { mkdirSync(dirname(join(app, p)), { recursive: true }); writeFileSync(join(app, p), s); };
function swap(path, anchor, replacement) {
  const parts = read(path).split(anchor);
  if (parts.length !== 2) throw new Error(`${path}: anchor found ${parts.length - 1} times: ${anchor.slice(0, 70)}`);
  write(path, parts[0] + replacement + parts[1]);
}

const report = { copied: [], added: [], handPorted: [] };
for (const path of git('diff', '--name-only', FROM, TO, '--', 'src', 'shared').trim().split('\n')) {
  let before = null;
  try { before = lf(git('show', `${FROM}:${path}`)); } catch { /* new in the feature */ }
  const inTree = existsSync(join(app, path));
  if (before === null) {
    if (inTree) throw new Error(`${path} is new in the feature but already in the live tree`);
    if (BINARY.test(path)) { mkdirSync(dirname(join(app, path)), { recursive: true }); writeFileSync(join(app, path), gitBytes('show', `${TO}:${path}`)); }
    else write(path, lf(git('show', `${TO}:${path}`)));
    report.added.push(path);
  } else if (inTree && read(path) === before) {
    write(path, lf(git('show', `${TO}:${path}`)));
    report.copied.push(path);
  } else report.handPorted.push(path);
}
if (report.handPorted.length) { console.log('HAND-PORT NEEDED:', report.handPorted.join(', ')); }

writeFileSync(join(here, 'port-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`copied ${report.copied.length}, added ${report.added.length}, hand-ported ${report.handPorted.length}`);
