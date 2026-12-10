import { FieldValue } from 'firebase-admin/firestore';
import { CallableError } from '../errors.js';
import { auditRow } from '../audit.js';
import { canManagePasses } from '../../shared/tempPass.js';
import { SIGNATURE_MAX_BYTES, samePrincipal, signatureBytesError, signatureStatus, usableSignature } from '../../shared/principalSignature.js';

// The principal's signature on temporary passes (spec 2026-12-10 new layout). No rule opens this document to
// clients: staff who print passes read it here, and advisers through getApprovedTempPasses.
export const SIGNATURE_DOC = 'settings/principal_signature';
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const DENIED = 'Temporary passes are for administrators, grade level coordinators and logistic operators.';
const NAME_CHANGED = 'The principal’s name changed. Reload the page and try again.';
const fail = (code, message) => { throw new CallableError(code, message); };
const row = (email, action) => auditRow({ action, actorType: 'staff', actorUid: email, targetType: 'settings', targetId: 'principal_signature' });

// Administrators only (adminCall). principalName is the name shown beside the preview, so a signature is never
// tied to a name another administrator saved meanwhile.
export async function savePrincipalSignature({ db, email }, { contentBase64, principalName }) {
  if (typeof contentBase64 !== 'string' || contentBase64.length > Math.ceil(SIGNATURE_MAX_BYTES * 4 / 3) + 4
      || !BASE64.test(contentBase64)) fail('invalid-argument', 'The signature must be a PNG image of 100 KB or less.');
  const problem = signatureBytesError(Buffer.from(contentBase64, 'base64'));
  if (problem) fail('invalid-argument', problem);
  return db.runTransaction(async (tx) => {
    const saved = String((await tx.get(db.doc('settings/app'))).data()?.principalName ?? '').trim();
    if (!saved) fail('failed-precondition', 'Save the principal’s name first.');
    if (!samePrincipal(saved, principalName)) fail('failed-precondition', NAME_CHANGED);
    tx.set(db.doc(SIGNATURE_DOC), { png: contentBase64, principalName: saved, updatedAt: FieldValue.serverTimestamp(), updatedBy: email });
    tx.set(db.collection('audit_log').doc(), row(email, 'principalSignature.saved'));
    return { ok: true };
  });
}

// Administrators only (adminCall).
export function removePrincipalSignature({ db, email }) {
  return db.runTransaction(async (tx) => {
    const ref = db.doc(SIGNATURE_DOC);
    if (!(await tx.get(ref)).exists) return { removed: 0 };
    tx.delete(ref);
    tx.set(db.collection('audit_log').doc(), row(email, 'principalSignature.removed'));
    return { removed: 1 };
  });
}

// principalName is the name the caller is about to print: a screen with an earlier one must not get this signature.
export async function getPrincipalSignature({ db, profile }, { principalName }) {
  if (!canManagePasses(profile)) fail('permission-denied', DENIED);
  const [settings, signature] = await Promise.all([db.doc('settings/app').get(), db.doc(SIGNATURE_DOC).get()]);
  const saved = settings.data()?.principalName;
  if (!samePrincipal(saved, principalName)) fail('failed-precondition', NAME_CHANGED);
  return { status: signatureStatus(signature.data(), saved), contentBase64: usableSignature(signature.data(), saved) };
}
