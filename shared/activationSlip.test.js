import { describe, expect, it } from 'vitest';
import { activationUrl, formatCodeForPrint, slipInstructions, SLIP_REASONS, SLIP_REASON_MAX, slipReasonText } from './activationSlip.js';

describe('activation slip text', () => {
  it('builds the activation link without a doubled slash', () => {
    expect(activationUrl('https://bnhs-parent.web.app/', 'K7M4P2XQ')).toBe('https://bnhs-parent.web.app/activate?c=K7M4P2XQ');
  });
  it('prints the code in two groups of four', () => {
    expect(formatCodeForPrint('K7M4P2XQ')).toBe('K7M4-P2XQ');
  });
  it('names the portal host and school year', () => {
    const text = slipInstructions('https://bnhs-parent.web.app/', '2026-2027');
    expect(text).toContain('bnhs-parent.web.app.');
    expect(text).toContain('Valid SY 2026-2027');
  });
});

describe('slipReasonText', () => {
  it('offers Lost, Damaged, Not received and Other', () => {
    expect(SLIP_REASONS.map(([value]) => value)).toEqual(['lost', 'damaged', 'not-received', 'other']);
  });
  it('turns a fixed choice into its label', () => {
    expect(slipReasonText('lost')).toBe('Lost');
    expect(slipReasonText('not-received', 'ignored')).toBe('Not received');
  });
  it('needs text for Other and keeps it within the limit', () => {
    expect(slipReasonText('other', '   ')).toBe('');
    expect(slipReasonText('other', '  Torn  in half ')).toBe('Other: Torn in half');
    expect(slipReasonText('other', 'x'.repeat(400))).toHaveLength(SLIP_REASON_MAX);
  });
  it('is empty for no choice or an unknown one', () => {
    expect(slipReasonText('')).toBe('');
    expect(slipReasonText('stolen')).toBe('');
  });
});
