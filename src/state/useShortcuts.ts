import { useEffect, useRef } from 'react';
import { getProjectDuration } from '../core/project.ts';
import { deleteSelected, duplicateSelected, nudgeSelected, splitSelected, stepPlayhead, type ActionResult } from './actions.ts';
import type { EditorSession } from './session.ts';
import { commandForKey, type Command, type FocusKind } from './shortcuts.ts';

function focusKind(el: Element | null): FocusKind {
  if (!(el instanceof HTMLElement)) return 'none';
  const tag = el.tagName;
  if (el.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT') return 'text';
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    if (type === 'range') return 'slider';
    if (['checkbox', 'radio', 'button', 'submit', 'color', 'file'].includes(type)) return 'control';
    return 'text';
  }
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return 'control';
  const role = el.getAttribute('role');
  if (role === 'slider') return 'slider';
  if (role && ['button', 'tab', 'menuitem', 'switch', 'checkbox', 'radio'].includes(role)) return 'control';
  return 'none';
}

export interface ShortcutUi {
  zoom(direction: 1 | -1): void;
  fit(): void;
  help(): void;
  notify(result: ActionResult): void;
}

/**
 * Applies the keyboard shortcuts to the open editor. Disabled while a dialog is open.
 * Mouse clicks release focus from buttons so Space keeps meaning play / pause.
 */
export function useShortcuts(session: EditorSession, enabled: boolean, ui: ShortcutUi) {
  const uiRef = useRef(ui);
  uiRef.current = ui;

  useEffect(() => {
    if (!enabled) return;
    const run = (cmd: Command) => {
      const { store, player, saver } = session;
      const u = uiRef.current;
      switch (cmd.type) {
        case 'togglePlay':
          player.toggle();
          break;
        case 'undo':
          store.undo();
          break;
        case 'redo':
          store.redo();
          break;
        case 'delete':
          u.notify(deleteSelected(session));
          break;
        case 'split':
          u.notify(splitSelected(session));
          break;
        case 'duplicate':
          u.notify(duplicateSelected(session));
          break;
        case 'save':
          void saver.flush();
          break;
        case 'step':
          stepPlayhead(session, cmd.frames / store.getProject().settings.fps);
          break;
        case 'stepSeconds':
          stepPlayhead(session, cmd.seconds);
          break;
        case 'nudge':
          u.notify(nudgeSelected(session, cmd.direction, cmd.fine));
          break;
        case 'toStart':
          player.seek(0);
          break;
        case 'toEnd':
          player.seek(getProjectDuration(store.getProject()));
          break;
        case 'zoom':
          u.zoom(cmd.direction);
          break;
        case 'fit':
          u.fit();
          break;
        case 'deselect':
          store.select(null);
          break;
        case 'help':
          u.help();
          break;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const cmd = commandForKey(e, focusKind(document.activeElement));
      if (!cmd) return;
      e.preventDefault();
      run(cmd);
    };
    // Buttons activate on Space-up; when Space was taken as play / pause, stop that too.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' && focusKind(document.activeElement) !== 'control' && focusKind(document.activeElement) !== 'text') e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      if (e.detail === 0) return; // keyboard activation keeps its focus
      const button = (e.target as Element | null)?.closest?.('button');
      if (button && !button.hasAttribute('aria-haspopup') && !button.closest('[role="dialog"]')) button.blur();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('click', onClick, true);
    };
  }, [session, enabled]);
}
