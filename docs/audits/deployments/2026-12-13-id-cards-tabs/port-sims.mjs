// Copies the LIVE SIMS release tree (2026-12-10 temp-pass-new-layout tree, live version dd470c7ca69cc8db) and ports
// the ID Cards reorganization (PR #138) onto it. Run from the worktree root:
//   node .superpowers/releases/id-cards-tabs/sims/port-sims.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handPort } from './hand-port.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const base = resolve(root, '../temp-student-id-pass-97a900/.superpowers/releases/temp-pass-new-layout/sims/tree/sims');
const out = join(here, 'tree');
if (existsSync(out)) throw new Error('tree/ already exists; remove its node_modules junction with .Delete() before deleting it.');
const FROM = '37ff380';   // master the live tree was ported to (PR #136)
const TO = '48f64d3';     // merged PR #138
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
const lf = (s) => s.replace(/\r\n/g, '\n');

const skip = new Set(['node_modules', 'dist-baseline', 'dist-new', 'dist', 'dist-tree', 'dist-base']);
cpSync(base, join(out, 'sims'), { recursive: true,
  filter: (p) => !relative(base, p).split(sep).some((part) => skip.has(part) || part === '.env') });
const app = join(out, 'sims');
const read = (p) => lf(readFileSync(join(app, p), 'utf8'));
const write = (p, s) => { mkdirSync(dirname(join(app, p)), { recursive: true }); writeFileSync(join(app, p), s); };

const report = { from: FROM, to: TO, copied: [], added: [], removed: [], handPort: [] };
const changes = git('diff', '--no-renames', '--name-status', FROM, TO, '--', 'src', 'shared', 'tests').trim().split('\n');
for (const line of changes) {
  const [status, path] = line.split('\t');
  const inTree = existsSync(join(app, path));
  if (status === 'A') {
    if (inTree) { report.handPort.push(`${path} (new in PR, already in tree)`); continue; }
    write(path, lf(git('show', `${TO}:${path}`)));
    report.added.push(path);
    continue;
  }
  if (!inTree || read(path) !== lf(git('show', `${FROM}:${path}`))) { report.handPort.push(path); continue; }
  if (status === 'D') { rmSync(join(app, path)); report.removed.push(path); }
  else { write(path, lf(git('show', `${TO}:${path}`))); report.copied.push(path); }
}
report.handPorted = handPort({ root, app, FROM, TO, git, lf, read, write });
const left = report.handPort.filter((p) => !report.handPorted.includes(p));
if (left.some((p) => !p.startsWith('tests/'))) throw new Error(`still to hand-port: ${left.join(', ')}`);
report.handPort = left;
if (left.length) console.log('left unported (not shipped):', left.join(', '));
writeFileSync(join(here, 'port-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`copied ${report.copied.length}, added ${report.added.length}, removed ${report.removed.length}, hand-ported ${report.handPorted.length}`);
