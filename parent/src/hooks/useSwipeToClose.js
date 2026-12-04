import { useEffect, useRef } from 'react';

// A drag has to travel this far down before the sheet follows the finger, so a tap or a small
// wobble on a checkbox stays a tap.
export const SWIPE_START = 10;

// Whether a finished downward drag should close the sheet: far enough (a quarter of the sheet,
// at most 120 px), or a quick flick that still moved a little.
export function shouldCloseOnSwipe({ dy, ms, height }) {
  if (!(dy > 0)) return false;
  if (dy >= Math.min(120, height * 0.25)) return true;
  return dy >= 40 && ms > 0 && dy / ms >= 0.5;
}

// Fields where a vertical drag means "scroll or select text", not "close".
const keepsDrag = (target) => target instanceof Element && Boolean(target.closest('textarea, select, input[type="range"], [data-no-swipe]'));
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Swipe the sheet down to close it, like the native bottom sheets on phones. The drag only starts
// when the sheet is scrolled to its top, so scrolling a long list still scrolls. `onClose` decides
// what closing means (a sheet may ask "Close without saving?" first); if the sheet is still there
// afterwards, it slides back into place. Nothing happens while `disabled` (a send in progress).
export function useSwipeToClose(ref, { onClose, disabled = false }) {
  const latest = useRef({ onClose, disabled });
  useEffect(() => { latest.current = { onClose, disabled }; }, [onClose, disabled]);

  useEffect(() => {
    const sheet = ref.current;
    if (!sheet) return undefined;
    let drag = null; // { y, x, t, active }
    const place = (dy, animate) => {
      sheet.style.transition = animate && !reducedMotion() ? 'transform 0.18s ease-out' : 'none';
      sheet.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
    };
    const start = (e) => {
      if (latest.current.disabled || e.touches.length !== 1 || sheet.scrollTop > 0 || keepsDrag(e.target)) { drag = null; return; }
      const t = e.touches[0];
      drag = { y: t.clientY, x: t.clientX, t: e.timeStamp, active: false };
    };
    const move = (e) => {
      if (!drag) return;
      const t = e.touches[0];
      const dy = t.clientY - drag.y;
      if (!drag.active) {
        // Upward or sideways first: it is a scroll or a horizontal gesture, so let it be.
        if (dy < 0 || Math.abs(t.clientX - drag.x) > Math.abs(dy)) { if (Math.abs(dy) > SWIPE_START || Math.abs(t.clientX - drag.x) > SWIPE_START) drag = null; return; }
        if (dy < SWIPE_START || sheet.scrollTop > 0) return;
        drag.active = true;
      }
      e.preventDefault();
      place(dy, false);
    };
    const end = (e) => {
      const was = drag;
      drag = null;
      if (!was?.active) return;
      const t = e.changedTouches[0];
      const dy = t.clientY - was.y;
      const close = !latest.current.disabled && shouldCloseOnSwipe({ dy, ms: e.timeStamp - was.t, height: sheet.offsetHeight });
      if (!close) { place(0, true); return; }
      place(sheet.offsetHeight, true);
      window.setTimeout(() => {
        latest.current.onClose();
        // Still mounted (for example a "Close without saving?" step): slide back.
        if (sheet.isConnected) place(0, true);
      }, reducedMotion() ? 0 : 180);
    };
    const cancel = () => { if (drag?.active) place(0, true); drag = null; };
    sheet.addEventListener('touchstart', start, { passive: true });
    sheet.addEventListener('touchmove', move, { passive: false });
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', cancel);
    return () => {
      sheet.removeEventListener('touchstart', start);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', cancel);
    };
  }, [ref]);
}
