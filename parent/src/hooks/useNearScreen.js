import { useEffect, useState } from 'react';

// True once the element has come within `margin` of the screen, and true from then on.
// No ref, no answer; without IntersectionObserver, true at once.
export function useNearScreen(ref, margin = '200px') {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref?.current;
    if (near || !element) return undefined;
    if (typeof IntersectionObserver !== 'function') { setNear(true); return undefined; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true);
    }, { rootMargin: margin });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, ref, margin]);
  return near;
}
