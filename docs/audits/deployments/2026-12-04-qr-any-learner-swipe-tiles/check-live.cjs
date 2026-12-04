// Read-only (GET only) checks of project bnhs-sims before and after the functions step.
// node check-live.cjs <before|after> functions
const path = require('path');
const root = path.resolve(__dirname, '../../..');
const lib = (p) => require(path.join(root, 'node_modules', 'firebase-tools', 'lib', p));
const { requireAuth } = lib('requireAuth');
const { Client } = lib('apiv2');
const P = 'bnhs-sims';

// Live state this release was prepared on (read 2026-12-04; see live/live-state.json).
const FUNCTION_COUNT = 95;
const CHANGED = {
  requestQrReprintsFn: 'requestqrreprintsfn-00001-bot', withdrawQrReprintFn: 'withdrawqrreprintfn-00001-ley',
  getQrReprintRequestsFn: 'getqrreprintrequestsfn-00001-quy', listQrReprintRequestsFn: 'listqrreprintrequestsfn-00001-kap',
  approveQrReprintFn: 'approveqrreprintfn-00001-dap', declineQrReprintFn: 'declineqrreprintfn-00001-qav',
};

async function functions() {
  const r = await new Client({ urlPrefix: 'https://cloudfunctions.googleapis.com', auth: true })
    .get(`/v2/projects/${P}/locations/-/functions`, { queryParams: { pageSize: 300 }, resolveOnHTTPError: true });
  if (r.status !== 200) throw new Error(`functions list: HTTP ${r.status}`);
  return new Map((r.body.functions || []).map((f) => [f.name.split('/').pop(), { state: f.state, revision: f.serviceConfig?.revision }]));
}
const problems = [];
const need = (ok, message) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`); if (!ok) problems.push(message); };

(async () => {
  const [when, step] = process.argv.slice(2);
  if (!['before', 'after'].includes(when) || step !== 'functions') throw new Error('usage: check-live.cjs <before|after> functions');
  await requireAuth({ project: P, projectId: P });
  const live = await functions();
  need(live.size === FUNCTION_COUNT, `${FUNCTION_COUNT} functions are live (found ${live.size})`);
  for (const [name, old] of Object.entries(CHANGED)) {
    const f = live.get(name);
    if (when === 'before') need(f?.revision === old, `${name} is still ${old} (found ${f?.revision})`);
    else need(f?.state === 'ACTIVE' && f.revision !== old, `${name} has a new ACTIVE revision (${f?.revision})`);
  }
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(`FAIL ${e.message}`); process.exit(1); });
