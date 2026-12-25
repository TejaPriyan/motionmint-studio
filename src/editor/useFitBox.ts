import { useLayoutEffect, useState, type RefObject } from 'react';

export interface FitBox {
  w: number;
  h: number;
  /** The element's own inner size, so callers can tell how much room is left round the box. */
  cw: number;
  ch: number;
}

/** The largest box with the given width / height ratio that fits inside the element (minus `pad` on every side). */
export function useFitBox(ref: RefObject<HTMLElement | null>, ratio: number, pad = 0): FitBox {
  const [box, setBox] = useState<FitBox>({ w: 0, h: 0, cw: 0, ch: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cw = el.clientWidth - pad * 2;
      const ch = el.clientHeight - pad * 2;
      if (cw <= 0 || ch <= 0) return;
      let w = cw;
      let h = w / ratio;
      if (h > ch) {
        h = ch;
        w = h * ratio;
      }
      w = Math.floor(w);
      h = Math.floor(h);
      const cwFull = el.clientWidth;
      const chFull = el.clientHeight;
      setBox((prev) => (prev.w === w && prev.h === h && prev.cw === cwFull && prev.ch === chFull ? prev : { w, h, cw: cwFull, ch: chFull }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, ratio, pad]);
  return box;
}
