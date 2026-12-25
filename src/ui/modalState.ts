import { useSyncExternalStore } from 'react';

/**
 * Tracks which dialogs are open. While any is open the page behind it is made
 * inert (no focus, no clicks, hidden from screen readers) and only the top
 * dialog stays interactive. Keyboard shortcuts also pause.
 */
const stack: HTMLElement[] = [];
const listeners = new Set<() => void>();
let version = 0;

function apply() {
  const root = document.getElementById('root');
  if (root) root.toggleAttribute('inert', stack.length > 0);
  stack.forEach((el, i) => el.toggleAttribute('inert', i < stack.length - 1));
  version++;
  for (const l of [...listeners]) l();
}

export const modalState = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  getSnapshot: () => version,
  push(el: HTMLElement) {
    stack.push(el);
    apply();
  },
  remove(el: HTMLElement) {
    const i = stack.indexOf(el);
    if (i >= 0) stack.splice(i, 1);
    el.removeAttribute('inert');
    apply();
  },
  isOpen: () => stack.length > 0,
};

/** True while a dialog is open. */
export function useModalOpen(): boolean {
  useSyncExternalStore(modalState.subscribe, modalState.getSnapshot);
  return modalState.isOpen();
}
