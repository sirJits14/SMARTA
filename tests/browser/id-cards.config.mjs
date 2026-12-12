import base from './registrar.config.mjs';

// The real ID Cards page against the in-memory backend in id-cards-fixture.js. Every other data module
// is stubbed by the base config; nothing reaches production services.
const FIXTURE = '/tests/browser/id-cards-fixture.js';
export default {
  ...base,
  plugins: [{
    name: 'id-cards-fixture', enforce: 'pre',
    load(id) {
      const path = id.replaceAll('\\', '/');
      if (path.endsWith('/src/hooks/useCollection.js')) {
        return `export { useCollectionResource, useDocResource, useSchoolYearEnrollments, useSharedQueryResource, useStaffCollectionResource } from "${FIXTURE}";`;
      }
      if (path.endsWith('/src/data/tempPasses.js')) {
        return `export { issueTempPasses, revokeTempPass, listTempPassRequests, fulfilTempPassRequests, markTempPassRequestsPrinted, declineTempPassRequest, approveTempPassRequests } from "${FIXTURE}";`;
      }
      if (path.endsWith('/src/data/qrReprints.js')) return `export { listQrReprintRequests, approveQrReprint, declineQrReprint } from "${FIXTURE}";`;
    },
  }, ...base.plugins],
  server: { ...base.server, port: 5194 },
  cacheDir: '.superpowers/vite-id-cards',
  // Scan only this page for dependencies. The default scan also reads parent/, and a cold start then
  // answers 504 "outdated optimized dep" until the page is reloaded.
  optimizeDeps: { ...base.optimizeDeps, entries: ['tests/browser/id-cards.html'] },
};
