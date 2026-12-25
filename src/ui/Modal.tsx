import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LuX } from 'react-icons/lu';
import { modalState } from './modalState.ts';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** When false, Escape, the backdrop and the close button do nothing (e.g. while an export is running). */
  dismissable?: boolean;
}

/** Accessible dialog: labelled, traps focus (the page behind is inert), closes on Escape, restores focus. */
export function Modal({ title, onClose, children, footer, wide, dismissable = true }: ModalProps) {
  const backdrop = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const canDismiss = useRef(dismissable);
  canDismiss.current = dismissable;

  useEffect(() => {
    const el = backdrop.current;
    if (!el) return;
    const previous = document.activeElement as HTMLElement | null;
    modalState.push(el);
    const target = dialog.current?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog.current?.querySelector<HTMLElement>(FOCUSABLE) ?? dialog.current;
    target?.focus();
    const onKey = (e: KeyboardEvent) => {
      const isTop = el.getAttribute('inert') === null;
      if (!isTop) return;
      if (e.key === 'Escape' && canDismiss.current) {
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === 'Tab' && dialog.current) {
        const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
        if (!items.length) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      modalState.remove(el);
      previous?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      ref={backdrop}
      className="modal-backdrop"
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget && dismissable) onClose();
        pressedBackdrop.current = false;
      }}
    >
      <div ref={dialog} className={`modal${wide ? ' modal--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="modal__head">
          <h2 className="modal__title" id={titleId}>
            {title}
          </h2>
          {dismissable && (
            <button type="button" className="btn btn--ghost btn--icon btn--sm" onClick={onClose} aria-label="Close" data-tip="Close">
              <LuX size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="modal__body">{children}</div>
        {footer && <div className="modal__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
