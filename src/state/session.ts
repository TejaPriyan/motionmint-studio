import { getProjectDuration } from '../core/project.ts';
import type { Project } from '../core/types.ts';
import { Player } from '../engine/player.ts';
import { renderProjectThumbnail } from '../engine/thumbnail.ts';
import { MediaLibrary } from '../media/library.ts';
import { getStorage, isStorageAvailable } from '../storage/indexedDb.ts';
import { loadProjectState } from '../storage/persistence.ts';
import type { ProjectStorage } from '../storage/types.ts';
import { AutoSaver } from './autosave.ts';
import { EditorStore } from './editorStore.ts';

/**
 * Everything that belongs to one open project: the document store, its media,
 * the playback engine and the autosaver. Created when a project is opened and
 * closed (flushing the save) when the person leaves the editor.
 */
export class EditorSession {
  readonly store: EditorStore;
  readonly library: MediaLibrary;
  readonly player: Player;
  readonly saver: AutoSaver;
  /** Asset ids whose files could not be restored when the project was opened. */
  readonly missingOnOpen: string[];
  private readonly offProject: () => void;
  private readonly offLibrary: () => void;
  private closed = false;

  constructor(init: { project: Project; library?: MediaLibrary; storage: ProjectStorage | null; missing?: string[] }) {
    this.library = init.library ?? new MediaLibrary();
    this.store = new EditorStore(init.project);
    this.missingOnOpen = init.missing ?? [];
    this.player = new Player({ getProject: this.store.getProject, library: this.library });
    this.saver = new AutoSaver({
      storage: init.storage,
      store: this.store,
      blobs: this.library,
      thumbnail: (p) => renderProjectThumbnail(p, { size: 240 }),
    });
    // Keep the preview in step with the document.
    this.offProject = this.store.subscribeProject((project) => {
      const duration = getProjectDuration(project);
      if (this.player.time > duration) this.player.seek(duration);
      this.player.invalidate();
    });
    this.offLibrary = this.library.subscribe(() => this.player.invalidate());
  }

  /** Flushes the save, then releases the player, object URLs and listeners. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.saver.flush();
    } catch {
      /* the status already told the person; closing must not fail because of it */
    }
    this.offProject();
    this.offLibrary();
    this.saver.dispose();
    this.player.dispose();
    this.library.dispose();
  }
}

export function currentStorage(): ProjectStorage | null {
  return isStorageAvailable() ? getStorage() : null;
}

/** Starts editing a project that does not exist in storage yet. It is written straight away. */
export function createSession(project: Project, library?: MediaLibrary): EditorSession {
  const session = new EditorSession({ project, library, storage: currentStorage() });
  session.saver.start({ saveNow: true });
  return session;
}

/** Opens a stored project. Media that can no longer be found is flagged, not fatal. */
export async function openSession(id: string): Promise<EditorSession> {
  const storage = currentStorage();
  if (!storage) throw new Error("This browser isn't allowing local storage, so saved projects can't be opened.");
  const loaded = await loadProjectState(storage, id);
  const library = new MediaLibrary();
  for (const [assetId, blob] of loaded.blobs) library.setBlob(assetId, blob);
  for (const assetId of loaded.missing) library.markMissing(assetId);
  const session = new EditorSession({ project: loaded.project, library, storage, missing: loaded.missing });
  session.saver.markStored(loaded.blobs.keys());
  session.saver.start();
  return session;
}
