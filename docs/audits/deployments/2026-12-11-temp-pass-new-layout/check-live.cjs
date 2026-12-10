// Read-only (GET only) checks of project bnhs-sims before and after each publish step.
// node check-live.cjs <before|after> <functions|sims|parent>
const path = require('path');
const root = path.resolve(__dirname, '../../..');
const lib = (p) => require(path.join(root, 'node_modules', 'firebase-tools', 'lib', p));
const { requireAuth } = lib('requireAuth');
const { Client } = lib('apiv2');
const P = 'bnhs-sims';

// Live state this release was prepared on (read 2026-12-11 from production; see live/live-state.json).
const FUNCTION_COUNT = 99;
const NEW = ['savePrincipalSignatureFn', 'removePrincipalSignatureFn', 'getPrincipalSignatureFn'];
const CHANGED = { getApprovedTempPassesFn: 'getapprovedtemppassesfn-00001-dux' };
const BASE_VERSION = { 'bnhs-sims': 'd357c3fd6c200c45', 'bnhs-parent': '1f2b6fa6ecfd5b29' };
const SITE = { sims: 'bnhs-sims', parent: 'bnhs-parent' };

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

const problems = [];
const need = (ok, message) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`); if (!ok) problems.push(message); };

async function functionsAreNew() {
  const live = await functions();
  for (const name of NEW) need(live.get(name)?.state === 'ACTIVE', `function ${name} is live and ACTIVE`);
  for (const [name, old] of Object.entries(CHANGED)) {
    const f = live.get(name);
    need(f?.state === 'ACTIVE' && f.revision !== old, `function ${name} has a new ACTIVE revision (${f?.revision})`);
  }
  need(live.size === FUNCTION_COUNT + NEW.length, `${FUNCTION_COUNT + NEW.length} functions are live (found ${live.size})`);
}

const checks = {
  before: {
    functions: async () => {
      const live = await functions();
      need(live.size === FUNCTION_COUNT, `${FUNCTION_COUNT} functions are live (found ${live.size})`);
      for (const name of NEW) need(!live.has(name), `${name} does not exist yet`);
      for (const [name, revision] of Object.entries(CHANGED)) need(live.get(name)?.revision === revision, `${name} is still ${revision} (found ${live.get(name)?.revision})`);
    },
    sims: functionsAreNew,
    parent: async () => {
      await functionsAreNew();
      const version = await liveVersion('bnhs-sims');
      need(version !== BASE_VERSION['bnhs-sims'], `SIMS is already the new release (live ${version}); the Parent App must not print the new pass before SIMS and the functions can`);
    },
  },
  after: { functions: functionsAreNew, sims: async () => {}, parent: async () => {} },
};

(async () => {
  const [when, step] = process.argv.slice(2);
  if (!checks[when]?.[step]) throw new Error('usage: check-live.cjs <before|after> <functions|sims|parent>');
  await requireAuth({ project: P, projectId: P });
  const site = SITE[step];
  if (site && when === 'before') {
    const version = await liveVersion(site);
    need(version === BASE_VERSION[site], `${site} live version is still ${BASE_VERSION[site]} (found ${version})`);
  }
  await checks[when][step]();
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(`FAIL ${e.message}`); process.exit(1); });
