// Read-only (GET only) checks of project bnhs-sims before and after each publish step.
// node check-live.cjs <before|after> <parent|functions|sims>
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../../..');
const lib = (p) => require(path.join(root, 'node_modules', 'firebase-tools', 'lib', p));
const { requireAuth } = lib('requireAuth');
const { Client } = lib('apiv2');
const P = 'bnhs-sims';

// Live state this release was prepared on (read 2026-12-05 from production; see live/live-state.json).
const FUNCTION_COUNT_BEFORE = 95;
const NEW_FUNCTIONS = ['onIdCardBatchDeleted', 'onIdCardApprovedDeleted'];
const CHANGED = { getQrReprintRequestsFn: 'getqrreprintrequestsfn-00002-yib', requestQrReprintsFn: 'requestqrreprintsfn-00002-mav' };
const FUNCTION_COUNT_AFTER = FUNCTION_COUNT_BEFORE + NEW_FUNCTIONS.length;
const BASE_VERSION = { 'bnhs-sims': 'a5b243287a95bb5d', 'bnhs-parent': 'd715cef4169bac5f' };
const SITE = { sims: 'bnhs-sims', parent: 'bnhs-parent' };
const PARENT_BASE_MAIN = 'index-CU3x1iKW.js';
const PARENT_MARKER = 'Waiting for print'; // new Parent text; only the new bundle holds it

async function get(urlPrefix, p, queryParams) {
  const client = new Client({ urlPrefix, auth: true });
  const r = await client.get(p, { queryParams, resolveOnHTTPError: true });
  return { status: r.status, body: r.body };
}
async function functions() {
  const r = await get('https://cloudfunctions.googleapis.com', `/v2/projects/${P}/locations/-/functions`, { pageSize: 300 });
  if (r.status !== 200) throw new Error(`functions list: HTTP ${r.status}`);
  return new Map((r.body.functions || []).map((f) => [f.name.split('/').pop(), { state: f.state, revision: f.serviceConfig?.revision }]));
}
async function liveVersion(site) {
  const r = await get('https://firebasehosting.googleapis.com', `/v1beta1/projects/${P}/sites/${site}/releases`, { pageSize: 1 });
  if (r.status !== 200) throw new Error(`hosting ${site}: HTTP ${r.status}`);
  return r.body.releases?.[0]?.version?.name?.split('/').pop();
}
async function liveText(url) {
  const res = await fetch(url, { cache: 'no-store' });
  return res.ok ? res.text() : '';
}

const problems = [];
const need = (ok, message) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`); if (!ok) problems.push(message); };

async function parentIsNew() {
  const html = await liveText('https://bnhs-parent.web.app/');
  need(!html.includes(PARENT_BASE_MAIN), `the live Parent App is no longer ${PARENT_BASE_MAIN}`);
  const main = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
  const verification = path.join(__dirname, 'parent-live-verification.json');
  const files = fs.existsSync(verification) ? JSON.parse(fs.readFileSync(verification, 'utf8')).results.map((r) => r.path).filter((p) => p.endsWith('.js')) : [main?.slice(1)].filter(Boolean);
  let found = false;
  for (const file of files) { if ((await liveText(`https://bnhs-parent.web.app/${file}`)).includes(PARENT_MARKER)) { found = true; break; } }
  need(found, `the live Parent App contains the new text "${PARENT_MARKER}"`);
}
async function functionsAreNew() {
  const live = await functions();
  for (const name of NEW_FUNCTIONS) need(live.get(name)?.state === 'ACTIVE', `function ${name} is ACTIVE`);
  for (const [name, old] of Object.entries(CHANGED)) {
    const f = live.get(name);
    need(f?.state === 'ACTIVE' && f.revision !== old, `function ${name} has a new ACTIVE revision (${f?.revision})`);
  }
  need(live.size === FUNCTION_COUNT_AFTER, `${FUNCTION_COUNT_AFTER} functions are live (found ${live.size})`);
}

const checks = {
  before: {
    parent: async () => {
      const live = await functions();
      need(live.size === FUNCTION_COUNT_BEFORE, `${FUNCTION_COUNT_BEFORE} functions are live (found ${live.size})`);
      for (const name of NEW_FUNCTIONS) need(!live.has(name), `${name} is not live yet`);
      const html = await liveText('https://bnhs-parent.web.app/');
      need(html.includes(PARENT_BASE_MAIN), `the live Parent App is still ${PARENT_BASE_MAIN}`);
    },
    functions: async () => {
      await parentIsNew();
      const live = await functions();
      need(live.size === FUNCTION_COUNT_BEFORE, `${FUNCTION_COUNT_BEFORE} functions are live (found ${live.size})`);
      for (const name of NEW_FUNCTIONS) need(!live.has(name), `${name} is not live yet`);
      for (const [name, revision] of Object.entries(CHANGED)) need(live.get(name)?.revision === revision, `${name} is still ${revision} (found ${live.get(name)?.revision})`);
    },
    sims: async () => { await parentIsNew(); await functionsAreNew(); },
  },
  after: { parent: parentIsNew, functions: functionsAreNew, sims: async () => {} },
};

(async () => {
  const [when, step] = process.argv.slice(2);
  if (!checks[when]?.[step]) throw new Error('usage: check-live.cjs <before|after> <parent|functions|sims>');
  await requireAuth({ project: P, projectId: P });
  const site = SITE[step];
  if (site && when === 'before') {
    const version = await liveVersion(site);
    need(version === BASE_VERSION[site], `${site} live version is still ${BASE_VERSION[site]} (found ${version})`);
  }
  await checks[when][step]();
  process.exitCode = problems.length ? 1 : 0; // let Node finish on its own: exiting while fetch sockets close crashes on Windows
})().catch((e) => { console.error(`FAIL ${e.message}`); process.exit(1); });
