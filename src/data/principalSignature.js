import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';

const call = async (name, data) => (await httpsCallable(functions, name)(data)).data;

// The signature has no client access: these callables are the only way in or out
// (functions/src/handlers/principalSignature.js). principalName is the name on screen; the server refuses when
// it is no longer the saved one.
// { status: 'ready' | 'none' | 'name-changed', contentBase64: base64 | null }; staff who print passes.
export const getPrincipalSignature = (principalName) => call('getPrincipalSignatureFn', { principalName });
// Administrators only.
export const savePrincipalSignature = (contentBase64, principalName) => call('savePrincipalSignatureFn', { contentBase64, principalName });
export const removePrincipalSignature = () => call('removePrincipalSignatureFn', {});
