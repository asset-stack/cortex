// A sideways-scrolling row: sets data-fade on it ('start' | 'end' | 'both' | none) as it scrolls or resizes, so the
// .edge-fade class fades the side that has more. Returns a ref callback for the row.
import { useCallback, useRef } from 'react';

export function useEdgeFade() {
  const cleanup = useRef(null);
  return useCallback((el) => {
    cleanup.current?.();
    cleanup.current = null;
    if (!el) return;
    const update = () => {
      const start = el.scrollLeft > 2;
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      const v = start && end ? 'both' : start ? 'start' : end ? 'end' : '';
      if (v) el.dataset.fade = v; else delete el.dataset.fade;
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    cleanup.current = () => { el.removeEventListener('scroll', update); ro?.disconnect(); };
  }, []);
}
