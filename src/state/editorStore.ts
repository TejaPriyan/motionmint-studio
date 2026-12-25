import { History } from '../core/history.ts';
import { findClip } from '../core/project.ts';
import type { Project } from '../core/types.ts';

export interface CommitOptions {
  /** Edits sharing a key within a short window (slider drags, typing) collapse into one undo step. */
  key?: string;
  /** Select this clip after the change (null clears the selection). Leave undefined to keep the current selection. */
  select?: string | null;
}

/**
 * The editable document: the current project, its undo / redo history, the
 * selected clip and whether there are unsaved changes. It is framework
 * agnostic; React reads it through useSyncExternalStore (see hooks.ts).
 *
 * The project is immutable, so every edit is `commit(oldProject => newProject)`
 * using the pure operations in core/timeline.ts.
 */
export class EditorStore {
  private readonly history: History<Project>;
  private selectedId: string | null = null;
  private savedRef: Project;
  private readonly listeners = new Set<() => void>();
  private readonly projectListeners = new Set<(project: Project) => void>();

  constructor(project: Project, limit?: number) {
    this.history = new History<Project>(project, limit);
    this.savedRef = project;
  }

  /* -------------------------------------------------------------- observe */

  /** Fires on every change (project, selection, undo availability, saved state). */
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** Fires only when the project document itself changed. Autosave and the player listen here. */
  subscribeProject = (fn: (project: Project) => void): (() => void) => {
    this.projectListeners.add(fn);
    return () => {
      this.projectListeners.delete(fn);
    };
  };

  getProject = (): Project => this.history.present;
  getSelectedId = (): string | null => this.selectedId;
  canUndo = (): boolean => this.history.canUndo;
  canRedo = (): boolean => this.history.canRedo;
  isDirty = (): boolean => this.history.present !== this.savedRef;
  isGesturing = (): boolean => this.history.isGesturing;
  /** Number of undo steps currently available. */
  undoDepth = (): number => this.history.past.length;

  private emit(projectChanged: boolean) {
    if (projectChanged) for (const l of [...this.projectListeners]) l(this.history.present);
    for (const l of [...this.listeners]) l();
  }

  private fixSelection() {
    if (this.selectedId && !findClip(this.history.present, this.selectedId)) this.selectedId = null;
  }

  /* --------------------------------------------------------------- change */

  select(id: string | null) {
    if (id === this.selectedId) return;
    this.selectedId = id && findClip(this.history.present, id) ? id : null;
    this.emit(false);
  }

  /** Applies an edit. Returns false (and records nothing) when the edit changed nothing. */
  commit(update: Project | ((current: Project) => Project), opts: CommitOptions = {}): boolean {
    const current = this.history.present;
    const next = typeof update === 'function' ? update(current) : update;
    if (Object.is(next, current)) {
      if (opts.select !== undefined) this.select(opts.select);
      return false;
    }
    this.history.push(next, opts.key);
    if (opts.select !== undefined) this.selectedId = opts.select;
    this.fixSelection();
    this.emit(true);
    return true;
  }

  /** Bracket a drag: every commit between begin and end is a single undo step. */
  beginGesture() {
    this.history.begin();
  }
  endGesture() {
    if (!this.history.isGesturing) return;
    this.history.end();
    this.emit(false);
  }
  /** Abandon a drag and restore the state from before it started. */
  cancelGesture() {
    const before = this.history.present;
    const base = this.history.cancel();
    if (!base) return;
    if (!Object.is(before, base)) {
      this.fixSelection();
      this.emit(true);
    } else {
      this.emit(false);
    }
  }

  undo(): boolean {
    if (!this.history.undo()) return false;
    this.fixSelection();
    this.emit(true);
    return true;
  }

  redo(): boolean {
    if (!this.history.redo()) return false;
    this.fixSelection();
    this.emit(true);
    return true;
  }

  /* ---------------------------------------------------------- persistence */

  /** Called after a successful save so `isDirty` reflects reality. */
  markSaved(saved: Project) {
    this.savedRef = saved;
    this.emit(false);
  }

  /** Replaces everything (loading a project). History starts fresh. */
  load(project: Project) {
    this.history.reset(project);
    this.savedRef = project;
    this.selectedId = null;
    this.emit(true);
  }
}
