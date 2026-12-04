import { describe, expect, it } from 'vitest';
import { shouldCloseOnSwipe } from './useSwipeToClose.js';

describe('shouldCloseOnSwipe', () => {
  it('closes after a quarter of the sheet, at most 120 px', () => {
    expect(shouldCloseOnSwipe({ dy: 100, ms: 1000, height: 400 })).toBe(true);
    expect(shouldCloseOnSwipe({ dy: 99, ms: 1000, height: 400 })).toBe(false);
    expect(shouldCloseOnSwipe({ dy: 120, ms: 1000, height: 900 })).toBe(true);
  });
  it('closes on a quick flick that moved a little', () => {
    expect(shouldCloseOnSwipe({ dy: 60, ms: 80, height: 800 })).toBe(true);
    expect(shouldCloseOnSwipe({ dy: 30, ms: 20, height: 800 })).toBe(false);
  });
  it('never closes on an upward or empty drag', () => {
    expect(shouldCloseOnSwipe({ dy: 0, ms: 50, height: 400 })).toBe(false);
    expect(shouldCloseOnSwipe({ dy: -200, ms: 50, height: 400 })).toBe(false);
  });
});
