import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';

const call = async (name, data) => (await httpsCallable(functions, name)(data)).data;

// Adviser QR reprint requests (functions/src/handlers/qrReprints.js); administrators only.
// { requests, truncated }; 'pending' and 'approved' oldest first, 'printed' and 'declined' newest first; at most 200.
export const listQrReprintRequests = (status) => call('listQrReprintRequestsFn', { status });
// { ok: true }: approves into the Saved batch, or adds an approved request back when it left the batch.
export const approveQrReprint = (requestId) => call('approveQrReprintFn', { requestId });
// { ok: true }: closes the request, tells the adviser, and takes out the batch entry it added.
export const declineQrReprint = (requestId, reason) => call('declineQrReprintFn', { requestId, reason });
