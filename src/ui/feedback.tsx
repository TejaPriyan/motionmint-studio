import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { LuCircleAlert, LuCircleCheck, LuInfo, LuX } from 'react-icons/lu';
import { Modal } from './Modal.tsx';

type ToastKind = 'info' | 'ok' | 'error';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
  action?: { label: string; run: () => void };
}

export interface ConfirmOptions {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive and puts initial focus on Cancel. */
  danger?: boolean;
}

export interface Feedback {
  toast(text: string, opts?: { kind?: ToastKind; action?: ToastItem['action']; ms?: number }): void;
  confirm(opts: ConfirmOptions): Promise<boolean>;
}

const FeedbackContext = createContext<Feedback | null>(null);

export function useFeedback(): Feedback {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used inside <FeedbackProvider>.');
  return ctx;
}

/** Toasts (non-blocking, with an optional Undo-style action) and promise-based confirmation dialogs. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pending, setPending] = useState<{ opts: ConfirmOptions; resolve: (v: boolean) => void } | null>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback<Feedback['toast']>(
    (text, opts = {}) => {
      const id = nextId.current++;
      const kind = opts.kind ?? 'info';
      setToasts((t) => [...t.slice(-3), { id, kind, text, action: opts.action }]);
      window.setTimeout(() => dismiss(id), opts.ms ?? (kind === 'error' || opts.action ? 9000 : 4500));
    },
    [dismiss],
  );

  const confirm = useCallback<Feedback['confirm']>((opts) => new Promise<boolean>((resolve) => setPending({ opts, resolve })), []);
  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);
  const answer = (v: boolean) => {
    pending?.resolve(v);
    setPending(null);
  };

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            {t.kind === 'error' ? <LuCircleAlert size={18} aria-hidden="true" /> : t.kind === 'ok' ? <LuCircleCheck size={18} aria-hidden="true" /> : <LuInfo size={18} aria-hidden="true" />}
            <span className="toast__text">{t.text}</span>
            {t.action && (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              <LuX size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
      {pending && (
        <Modal
          title={pending.opts.title}
          onClose={() => answer(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => answer(false)} data-autofocus={pending.opts.danger ? '' : undefined}>
                {pending.opts.cancelLabel ?? 'Cancel'}
              </button>
              <button type="button" className={`btn ${pending.opts.danger ? 'btn--danger' : 'btn--primary'}`} onClick={() => answer(true)} data-autofocus={pending.opts.danger ? undefined : ''}>
                {pending.opts.confirmLabel}
              </button>
            </>
          }
        >
          <div style={{ color: 'var(--text-dim)' }}>{pending.opts.body}</div>
        </Modal>
      )}
    </FeedbackContext.Provider>
  );
}
