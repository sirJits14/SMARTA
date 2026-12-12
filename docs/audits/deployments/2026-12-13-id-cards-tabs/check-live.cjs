// Read-only (GET only): SIMS must still be the release this one was built on.
const path = require('path');
const root = path.resolve(__dirname, '../../..');
const lib = (p) => require(path.join(root, 'node_modules', 'firebase-tools', 'lib', p));
const { requireAuth } = lib('requireAuth');
const { Client } = lib('apiv2');
const P = 'bnhs-sims';
const BASE_VERSION = 'dd470c7ca69cc8db';
(async () => {
  await requireAuth({ project: P, projectId: P });
  const client = new Client({ urlPrefix: 'https://firebasehosting.googleapis.com', auth: true });
  const r = await client.get(`/v1beta1/projects/${P}/sites/bnhs-sims/releases`, { queryParams: { pageSize: 3 }, resolveOnHTTPError: true });
  if (r.status !== 200) throw new Error(`hosting releases: HTTP ${r.status}`);
  for (const x of r.body.releases || []) console.log(`     ${x.releaseTime}  ${x.version?.name?.split('/').pop()}  ${x.message || ''}`);
  const live = r.body.releases?.[0]?.version?.name?.split('/').pop();
  console.log(`${live === BASE_VERSION ? 'ok  ' : 'FAIL'} bnhs-sims live version is ${BASE_VERSION} (found ${live})`);
  process.exit(live === BASE_VERSION ? 0 : 1);
})().catch((e) => { console.error(`FAIL ${e.message}`); process.exit(1); });
