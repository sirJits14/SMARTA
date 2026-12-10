// Copies the LIVE SIMS release tree (2026-12-07 kiosk-sort tree, live version 5791629c536d0066) and ports the
// adviser pass printing changes (PR #134) onto it. Run from the worktree root:
//   node .superpowers/releases/adviser-pass-printing/sims/port-sims.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const base = resolve(root, '../kiosk-devices-alphabetical-75b5ad/.superpowers/releases/kiosk-sort/sims/tree');
const out = join(here, 'tree');
if (existsSync(out)) throw new Error('tree/ already exists; remove its node_modules junction with .Delete() before deleting it.');
const FROM = 'a604f4e';   // master just before the feature
const TO = '523ccfe';     // merged PR #134
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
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
    write(path, lf(git('show', `${TO}:${path}`)));
    report.added.push(path);
  } else if (inTree && read(path) === before) {
    write(path, lf(git('show', `${TO}:${path}`)));
    report.copied.push(path);
  } else report.handPorted.push(path);
}
const expected = ['src/pages/idCards/TempPassesTab.test.js'];
if (JSON.stringify([...report.handPorted].sort()) !== JSON.stringify(expected)) {
  throw new Error(`Unexpected files differ from the base: ${report.handPorted.join(', ')}`);
}

// The live tree's own TempPassesTab test (it has no staffQueries hooks): add only what the feature adds.
const test = 'src/pages/idCards/TempPassesTab.test.js';
swap(test, `declineTempPassRequest: vi.fn(),\n}));`, `declineTempPassRequest: vi.fn(), approveTempPassRequests: vi.fn(),\n}));`);
swap(test, `describe('temporary passes tab', () => {\n`, `describe('temporary passes tab', () => {
  it('leaves a learner whose adviser will print to the approval', () => {
    const pending = { requests: [{ id: 'r3', studentId: 's3', status: 'pending', method: 'self', blocker: null, prepared: false }], truncated: false, loading: false, error: null };
    const html = render({ role: 'admin' }, { pending });
    expect(html).toMatch(/CRUZ, ANA<\\/td>(?:(?!<\\/tr>)[\\s\\S])*>Waiting for approval</);
    expect(html).not.toContain('>Requested<');
    expect(html).toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
    expect(render({ role: 'admin' })).not.toMatch(/<input[^>]*aria-label="Select CRUZ, ANA"[^>]*disabled=""/);
  });
`);

writeFileSync(join(here, 'port-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`copied ${report.copied.length}, added ${report.added.length}, hand-ported ${report.handPorted.length}`);
