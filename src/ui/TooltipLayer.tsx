import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface Tip {
  text: string;
  rect: DOMRect;
  place: 'top' | 'bottom' | 'right';
}

/**
 * One tooltip for the whole app: any element with `data-tip="..."` gets it on
 * hover (after a short delay) and on keyboard focus. Rendered at the top level so
 * scrolling panels and the timeline can never clip it.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer = 0;
    let current: Element | null = null;
    let keyboard = false; // tooltips follow keyboard focus only while the keyboard is what is being used
    const open = (el: Element) => {
      const text = el.getAttribute('data-tip');
      if (!text) return;
      setTip({ text, rect: el.getBoundingClientRect(), place: (el.getAttribute('data-tip-pos') as Tip['place']) ?? 'bottom' });
    };
    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const onOver = (e: Event) => {
      if ((e as PointerEvent).pointerType === 'touch') return; // a finger has no hover
      const el = (e.target as Element | null)?.closest?.('[data-tip]') ?? null;
      if (el === current) return;
      hide();
      current = el;
      if (el) timer = window.setTimeout(() => open(el), 380);
    };
    const onFocus = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]');
      if (keyboard && el && el.matches(':focus-visible')) {
        current = el;
        open(el);
      }
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerleave', hide);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    const onPointerDown = () => {
      keyboard = false;
      hide();
    };
    const onKeyDown = () => {
      keyboard = true;
      hide();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerleave', hide);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    const { rect, place } = tip;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = place === 'right' ? rect.right + 8 : rect.left + rect.width / 2 - w / 2;
    let top = place === 'top' ? rect.top - h - 8 : place === 'right' ? rect.top + rect.height / 2 - h / 2 : rect.bottom + 8;
    if (place === 'bottom' && top + h > window.innerHeight - 4) top = rect.top - h - 8;
    if (place === 'top' && top < 4) top = rect.bottom + 8;
    left = Math.max(6, Math.min(left, window.innerWidth - w - 6));
    top = Math.max(6, Math.min(top, window.innerHeight - h - 6));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.visibility = 'visible';
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={box} className="tooltip" role="tooltip" style={{ left: 0, top: 0, visibility: 'hidden' }}>
      {tip.text}
    </div>
  );
}
