// Read-only: compares every file of a built folder with what the site serves.
// node verify-hosting.mjs <distDir> <https://site> [--json out.json]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const [dist, site, flag, out] = process.argv.slice(2);
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const sha = (b) => createHash('sha256').update(b).digest('hex');
const files = walk(dist).map((p) => relative(dist, p).replaceAll('\\', '/'))
  .filter((p) => !p.split('/').some((part) => part.startsWith('.')));
const results = [];
for (const path of files) {
  const res = await fetch(`${site}/${path === 'index.html' ? '' : encodeURI(path)}`, { cache: 'no-store' });
  const live = Buffer.from(await res.arrayBuffer());
  results.push({ path, status: res.status, match: sha(live) === sha(readFileSync(join(dist, path))) });
}
const bad = results.filter((r) => !r.match);
if (flag === '--json') writeFileSync(out, JSON.stringify({ site, checkedAt: new Date().toISOString(), total: results.length, matched: results.length - bad.length, results }, null, 1));
console.log(`${results.length - bad.length}/${results.length} files match ${site}`);
for (const r of bad.slice(0, 15)) console.log(`  differs: ${r.path} (${r.status})`);
process.exit(bad.length ? 1 : 0);
