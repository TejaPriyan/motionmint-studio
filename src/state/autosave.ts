import type { Project } from '../core/types.ts';
import { newSaveSession, saveProjectState, type BlobSource } from '../storage/persistence.ts';
import type { ProjectStorage } from '../storage/types.ts';
import type { EditorStore } from './editorStore.ts';

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error' | 'unavailable';

export interface SaveState {
  status: SaveStatus;
  /** Epoch ms of the last successful save, or null if nothing was saved in this session. */
  lastSavedAt: number | null;
  /** Plain-language reason when status is 'error' or 'unavailable'. */
  message: string | null;
}

export interface AutoSaverDeps {
  /** null when the browser offers no persistent storage. */
  storage: ProjectStorage | null;
  store: EditorStore;
  blobs: BlobSource;
  /** Optional: renders the recent-projects thumbnail. Failures are ignored. */
  thumbnail?: (project: Project) => Promise<string | undefined>;
  /** Quiet time after the last edit before saving. */
  delayMs?: number;
}

/**
 * Saves the open project shortly after it stops changing and reports an honest
 * status ("Saved", "Saving...", "Unsaved changes", or why saving is impossible).
 */
export class AutoSaver {
  private state: SaveState = { status: 'saved', lastSavedAt: null, message: null };
  private readonly listeners = new Set<() => void>();
  private readonly session = newSaveSession();
  private readonly deps: AutoSaverDeps;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private again = false;
  /** True until the project has been written at least once (a new project must exist in storage). */
  private pending = false;
  private stopped = false;
  private off: (() => void) | null = null;

  constructor(deps: AutoSaverDeps) {
    this.deps = deps;
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): SaveState => this.state;

  private set(patch: Partial<SaveState>) {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }

  /** Tell the saver these media files are already in storage (a project that was just opened), so they are not rewritten. */
  markStored(assetIds: Iterable<string>) {
    for (const id of assetIds) this.session.saved.add(id);
  }

  /** Force an asset's media blob to be re-written on the next save (e.g. after relinking). */
  unmarkStored(assetId: string) {
    this.session.saved.delete(assetId);
  }

  /** Begin watching the store. `saveNow` writes the initial state too (a brand-new project must exist in storage). */
  start(opts: { saveNow?: boolean } = {}) {
    if (!this.deps.storage) {
      this.set({ status: 'unavailable', message: "This browser isn't allowing local storage, so your work can't be saved between visits. Export your video before closing the tab." });
    }
    this.off = this.deps.store.subscribeProject(() => this.onChange());
    if (opts.saveNow && this.state.status !== 'unavailable') {
      this.pending = true;
      this.set({ status: 'unsaved' });
      this.schedule(0);
    }
  }

  /** Something outside the project document changed what must be stored (a missing file was re-added). */
  touch() {
    if (this.stopped || this.state.status === 'unavailable') return;
    this.pending = true;
    this.onChange();
  }

  private onChange() {
    if (this.stopped) return;
    if (this.state.status === 'unavailable') return;
    if (this.running) this.again = true;
    else this.set({ status: 'unsaved' });
    this.schedule(this.deps.delayMs ?? 900);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.run();
    }, ms);
  }

  /** Saves immediately (used by Ctrl+S, leaving the editor and when the tab is hidden). */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.running) await this.running;
    if (this.stopped || this.state.status === 'unavailable') return;
    if (this.pending || this.deps.store.isDirty() || this.state.status === 'error') await this.run();
  }

  private run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const job = this.saveLoop().finally(() => {
      this.running = null;
    });
    this.running = job;
    return job;
  }

  private async saveLoop(): Promise<void> {
    const { storage, store, blobs, thumbnail } = this.deps;
    if (!storage || this.stopped) return;
    do {
      this.again = false;
      const snapshot = store.getProject();
      this.set({ status: 'saving' });
      try {
        let image: string | undefined;
        if (thumbnail) {
          try {
            image = await thumbnail(snapshot);
          } catch {
            image = undefined;
          }
        }
        await saveProjectState(storage, snapshot, blobs, this.session, { thumbnail: image || undefined });
        store.markSaved(snapshot);
        this.pending = false;
        this.set({ status: store.getProject() === snapshot ? 'saved' : 'unsaved', lastSavedAt: Date.now(), message: null });
      } catch (err) {
        this.again = false;
        this.set({ status: 'error', message: err instanceof Error ? err.message : 'Saving failed.' });
        return;
      }
    } while (this.again && !this.stopped);
  }

  dispose() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.off?.();
    this.off = null;
    this.listeners.clear();
  }
}

/** "Saved", "Saving...", "Unsaved changes", ... for the top bar. */
export function describeSaveState(s: SaveState, now: number = Date.now()): string {
  switch (s.status) {
    case 'saving':
      return 'Saving...';
    case 'unsaved':
      return 'Unsaved changes';
    case 'error':
      return 'Not saved';
    case 'unavailable':
      return 'Not saved (storage unavailable)';
    case 'saved': {
      if (!s.lastSavedAt) return 'All changes saved';
      const secs = Math.max(0, Math.round((now - s.lastSavedAt) / 1000));
      if (secs < 10) return 'Saved just now';
      if (secs < 60) return `Saved ${secs}s ago`;
      const mins = Math.round(secs / 60);
      if (mins < 60) return `Saved ${mins} min ago`;
      return 'All changes saved';
    }
  }
}
