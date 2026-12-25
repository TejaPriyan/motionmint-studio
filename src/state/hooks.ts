import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { findClip } from '../core/project.ts';
import type { Clip, Project, Track } from '../core/types.ts';
import { describeSaveState, type SaveState } from './autosave.ts';
import type { EditorSession } from './session.ts';

export const SessionContext = createContext<EditorSession | null>(null);

export function useSession(): EditorSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside an open editor.');
  return session;
}

/* --------------------------------------------------------------- document */

export function useProject(): Project {
  const { store } = useSession();
  return useSyncExternalStore(store.subscribe, store.getProject);
}

export function useSelectedId(): string | null {
  const { store } = useSession();
  return useSyncExternalStore(store.subscribe, store.getSelectedId);
}

export function useSelectedClip(): { clip: Clip; track: Track } | undefined {
  const project = useProject();
  const id = useSelectedId();
  return useMemo(() => (id ? findClip(project, id) : undefined), [project, id]);
}

export function useCanUndo(): boolean {
  const { store } = useSession();
  return useSyncExternalStore(store.subscribe, store.canUndo);
}
export function useCanRedo(): boolean {
  const { store } = useSession();
  return useSyncExternalStore(store.subscribe, store.canRedo);
}

export function useSaveState(): SaveState {
  const { saver } = useSession();
  return useSyncExternalStore(saver.subscribe, saver.getState);
}

/** "Saved just now" text that keeps itself fresh. */
export function useSaveLabel(): string {
  const state = useSaveState();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (state.status !== 'saved') return;
    const id = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, [state.status, state.lastSavedAt]);
  return describeSaveState(state, now);
}

/** Re-renders when media is added, removed or flagged missing. Returns a version number. */
export function useMediaVersion(): number {
  const { library } = useSession();
  return useSyncExternalStore(library.subscribe, library.getVersion);
}

/* ----------------------------------------------------------------- player */

/** Playhead time. Updates every frame while playing, so use it only in small components. */
export function usePlayerTime(): number {
  const { player } = useSession();
  return useSyncExternalStore(player.subscribe, player.getTime);
}

export function usePlaying(): boolean {
  const { player } = useSession();
  return useSyncExternalStore(player.subscribe, player.isPlaying);
}

export function usePlayerVolume(): number {
  const { player } = useSession();
  return useSyncExternalStore(player.subscribe, () => player.volume);
}

export function usePlayerMuted(): boolean {
  const { player } = useSession();
  return useSyncExternalStore(player.subscribe, () => player.muted);
}

export function usePlayerLooping(): boolean {
  const { player } = useSession();
  return useSyncExternalStore(player.subscribe, () => player.looping);
}

/* ------------------------------------------------------------- responsive */

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => (typeof window === 'undefined' ? false : window.matchMedia(query).matches));
  useEffect(() => {
    const mql = window.matchMedia(query);
    const on = () => setMatches(mql.matches);
    on();
    mql.addEventListener('change', on);
    return () => mql.removeEventListener('change', on);
  }, [query]);
  return matches;
}

/** wide: three columns. medium: inspector becomes a drawer. compact: one column with bottom sheets. */
export type Layout = 'wide' | 'medium' | 'compact';

export function useLayout(): Layout {
  const compact = useMediaQuery('(max-width: 759px)');
  const medium = useMediaQuery('(max-width: 1139px)');
  return compact ? 'compact' : medium ? 'medium' : 'wide';
}

export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}
