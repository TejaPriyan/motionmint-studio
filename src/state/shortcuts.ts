/**
 * Keyboard shortcuts as a pure mapping from a key event to a command, so the
 * mapping can be unit tested without a browser. The React hook that applies
 * the commands lives in hooks.ts.
 */

export type Command =
  | { type: 'togglePlay' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'delete' }
  | { type: 'split' }
  | { type: 'duplicate' }
  | { type: 'save' }
  | { type: 'step'; frames: number }
  | { type: 'stepSeconds'; seconds: number }
  | { type: 'nudge'; direction: -1 | 1; fine: boolean }
  | { type: 'toStart' }
  | { type: 'toEnd' }
  | { type: 'zoom'; direction: 1 | -1 }
  | { type: 'fit' }
  | { type: 'deselect' }
  | { type: 'help' };

export interface KeyInfo {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** What kind of element has focus, as far as shortcuts care. */
export type FocusKind = 'text' | 'slider' | 'control' | 'none';

export function commandForKey(e: KeyInfo, focus: FocusKind = 'none'): Command | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (focus === 'text') return null; // the field owns the keyboard (including its own undo)

  if (mod && !e.altKey) {
    if (key === 'z') return e.shiftKey ? { type: 'redo' } : { type: 'undo' };
    if (key === 'y') return { type: 'redo' };
    if (key === 's') return { type: 'save' };
    if (key === 'd') return { type: 'duplicate' };
    return null;
  }
  if (e.altKey && !mod) {
    if (key === 'ArrowLeft') return { type: 'nudge', direction: -1, fine: e.shiftKey };
    if (key === 'ArrowRight') return { type: 'nudge', direction: 1, fine: e.shiftKey };
    return null;
  }

  switch (key) {
    case ' ':
    case 'Spacebar':
      // Buttons and links keep Space for their own activation.
      return focus === 'control' ? null : { type: 'togglePlay' };
    case 'Delete':
    case 'Backspace':
      return { type: 'delete' };
    case 's':
      return { type: 'split' };
    case 'ArrowLeft':
      if (focus === 'slider') return null;
      return e.shiftKey ? { type: 'stepSeconds', seconds: -1 } : { type: 'step', frames: -1 };
    case 'ArrowRight':
      if (focus === 'slider') return null;
      return e.shiftKey ? { type: 'stepSeconds', seconds: 1 } : { type: 'step', frames: 1 };
    case 'Home':
      return focus === 'slider' ? null : { type: 'toStart' };
    case 'End':
      return focus === 'slider' ? null : { type: 'toEnd' };
    case 'Escape':
      return { type: 'deselect' };
    case '+':
    case '=':
      return { type: 'zoom', direction: 1 };
    case '-':
    case '_':
      return { type: 'zoom', direction: -1 };
    case '0':
      return { type: 'fit' };
    case '?':
      return { type: 'help' };
    default:
      return null;
  }
}

/** Shown in the shortcuts dialog. */
export const SHORTCUT_HELP: { keys: string; action: string }[] = [
  { keys: 'Space', action: 'Play / pause' },
  { keys: 'S', action: 'Split the selected clip at the playhead' },
  { keys: 'Delete / Backspace', action: 'Delete the selected clip' },
  { keys: 'Ctrl/Cmd + Z', action: 'Undo' },
  { keys: 'Ctrl/Cmd + Shift + Z  or  Ctrl/Cmd + Y', action: 'Redo' },
  { keys: 'Ctrl/Cmd + D', action: 'Duplicate the selected clip' },
  { keys: 'Ctrl/Cmd + S', action: 'Save now' },
  { keys: '← / →', action: 'Step the playhead one frame' },
  { keys: 'Shift + ← / →', action: 'Step the playhead one second' },
  { keys: 'Alt + ← / →', action: 'Nudge the selected clip (reorders it on the main track)' },
  { keys: 'Home / End', action: 'Jump to the start / end' },
  { keys: '+ / −', action: 'Zoom the timeline in / out' },
  { keys: '0', action: 'Fit the whole project in the timeline' },
  { keys: 'Esc', action: 'Deselect' },
  { keys: '?', action: 'Show this list' },
];
