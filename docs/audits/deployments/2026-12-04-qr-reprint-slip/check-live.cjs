// Read-only (GET only) checks of project bnhs-sims before and after each publish step.
// node check-live.cjs <before|after> <indexes|functions|sims|parent>
const path = require('path');
const root = path.resolve(__dirname, '../../..');
const lib = (p) => require(path.join(root, 'node_modules', 'firebase-tools', 'lib', p));
const { requireAuth } = lib('requireAuth');
const { Client } = lib('apiv2');
const P = 'bnhs-sims';

// Live state this release was prepared on (read 2026-12-04 from production; see live/live-state.json).
const FUNCTION_COUNT_BEFORE = 88;
const NEW_FUNCTIONS = ['requestQrReprintsFn', 'withdrawQrReprintFn', 'getQrReprintRequestsFn', 'listQrReprintRequestsFn',
  'approveQrReprintFn', 'declineQrReprintFn', 'reissueClassActivationCodeFn'];
const CHANGED = { onStudentWritten: 'onstudentwritten-00001-nej' };
const FUNCTION_COUNT_AFTER = FUNCTION_COUNT_BEFORE + NEW_FUNCTIONS.length;
const INDEX_COUNT_BEFORE = 37;
const BASE_VERSION = { 'bnhs-sims': '7735eb1ae2ea4c2e', 'bnhs-parent': 'b23425f6b6bca5b4' };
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

async function indexes() {
  const r = await get('https://firestore.googleapis.com', `/v1/projects/${P}/databases/(default)/collectionGroups/-/indexes`);
  if (r.status !== 200) throw new Error(`indexes list: HTTP ${r.status}`);
  return (r.body.indexes || []).filter((i) => i.queryScope === 'COLLECTION')
    .map((i) => ({ group: i.name.split('/collectionGroups/')[1].split('/')[0], state: i.state }));
}
async function qrIndexesReady() {
  const qr = (await indexes()).filter((i) => i.group === 'qr_reprint_requests');
  need(qr.length === 2 && qr.every((i) => i.state === 'READY'), `2 qr_reprint_requests indexes are READY (found ${qr.map((i) => i.state).join(',') || 'none'})`);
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
    indexes: async () => {
      const all = await indexes();
      need(all.length === INDEX_COUNT_BEFORE && all.every((i) => i.state === 'READY' && i.group !== 'qr_reprint_requests'),
        `${INDEX_COUNT_BEFORE} READY indexes and none for qr_reprint_requests yet (found ${all.length})`);
    },
    functions: async () => {
      await qrIndexesReady();
      const live = await functions();
      need(live.size === FUNCTION_COUNT_BEFORE, `${FUNCTION_COUNT_BEFORE} functions are live (found ${live.size})`);
      for (const name of NEW_FUNCTIONS) need(!live.has(name), `${name} is not live yet`);
      for (const [name, revision] of Object.entries(CHANGED)) need(live.get(name)?.revision === revision, `${name} is still ${revision} (found ${live.get(name)?.revision})`);
    },
    sims: async () => { await qrIndexesReady(); await functionsAreNew(); },
    parent: functionsAreNew,
  },
  after: { indexes: qrIndexesReady, functions: functionsAreNew, sims: async () => {}, parent: async () => {} },
};

(async () => {
  const [when, step] = process.argv.slice(2);
  if (!checks[when]?.[step]) throw new Error('usage: check-live.cjs <before|after> <indexes|functions|sims|parent>');
  await requireAuth({ project: P, projectId: P });
  const site = SITE[step];
  if (site && when === 'before') {
    const version = await liveVersion(site);
    need(version === BASE_VERSION[site], `${site} live version is still ${BASE_VERSION[site]} (found ${version})`);
  }
  await checks[when][step]();
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(`FAIL ${e.message}`); process.exit(1); });
