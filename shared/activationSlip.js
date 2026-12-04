// Activation slip text shared by SIMS (sheets of slips) and the Parent App (the one slip an adviser
// makes, spec 2026-12-04). Both must print the same link and words.
export const activationUrl = (base, code) => `${base.replace(/\/+$/, '')}/activate?c=${code}`;
export const formatCodeForPrint = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

// The adviser's separate slot is deliberately not mentioned here; parents
// are told about it in the parent app's consent notice.
export const slipInstructions = (portalUrl, schoolYear) =>
  `Scan the QR or enter this code at ${portalUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}. Valid SY ${schoolYear} · up to 2 parents/guardians. Keep this private. Activating means you agree to the school's privacy notice.`;

// Why an adviser makes a new slip. The chosen label (or "Other: <text>") is the reason stored on the
// revoked code and in the audit row.
export const SLIP_REASONS = [['lost', 'Lost'], ['damaged', 'Damaged'], ['not-received', 'Not received'], ['other', 'Other']];
export const SLIP_REASON_MAX = 200;

export function slipReasonText(choice, other = '') {
  if (choice === 'other') {
    const text = String(other ?? '').replace(/\s+/g, ' ').trim();
    return text ? `Other: ${text}`.slice(0, SLIP_REASON_MAX) : '';
  }
  return SLIP_REASONS.find(([value]) => value === choice)?.[1] ?? '';
}
