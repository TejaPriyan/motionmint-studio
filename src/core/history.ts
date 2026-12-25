import { HISTORY_LIMIT } from './constants.ts';

/**
 * Undo/redo for immutable snapshots. Because the project is an immutable tree
 * with structural sharing, keeping up to `limit` snapshots is cheap.
 *
 *  - `push(next, key)` records an undo step. Pushes that share a `key` and
 *    arrive within `coalesceMs` of each other (e.g. dragging a slider)
 *    collapse into a single step.
 *  - `begin()` / `end()` bracket a gesture (a drag): everything inside is one step.
 */
export class History<T> {
  present: T;
  past: T[] = [];
  future: T[] = [];
  private lastKey: string | undefined;
  private lastAt = 0;
  private gestureBase: T | undefined;
  private inGesture = false;
  readonly limit: number;
  readonly coalesceMs: number;

  constructor(initial: T, limit: number = HISTORY_LIMIT, coalesceMs: number = 700) {
    this.present = initial;
    this.limit = limit;
    this.coalesceMs = coalesceMs;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }

  push(next: T, key?: string, now: number = Date.now()): void {
    if (Object.is(next, this.present)) return;
    if (this.inGesture) {
      this.present = next;
      return;
    }
    if (key !== undefined && key === this.lastKey && now - this.lastAt < this.coalesceMs && this.past.length > 0) {
      this.present = next;
      this.lastAt = now;
      this.future = [];
      return;
    }
    this.record(this.present);
    this.present = next;
    this.lastKey = key;
    this.lastAt = now;
  }

  begin(): void {
    if (this.inGesture) return;
    this.inGesture = true;
    this.gestureBase = this.present;
  }

  end(): void {
    if (!this.inGesture) return;
    const base = this.gestureBase as T;
    this.inGesture = false;
    this.gestureBase = undefined;
    if (!Object.is(base, this.present)) {
      this.record(base);
      this.lastKey = undefined;
    }
  }

  /** Abandons a gesture (e.g. Escape during a drag): the state returns to how it was at `begin()`, with no undo step. */
  cancel(): T | undefined {
    if (!this.inGesture) return undefined;
    const base = this.gestureBase as T;
    this.inGesture = false;
    this.gestureBase = undefined;
    this.present = base;
    return base;
  }

  get isGesturing(): boolean {
    return this.inGesture;
  }

  undo(): T | undefined {
    if (this.inGesture) this.end();
    const prev = this.past.pop();
    if (prev === undefined) return undefined;
    this.future.push(this.present);
    this.present = prev;
    this.lastKey = undefined;
    return prev;
  }

  redo(): T | undefined {
    const next = this.future.pop();
    if (next === undefined) return undefined;
    this.past.push(this.present);
    this.present = next;
    this.lastKey = undefined;
    return next;
  }

  /** Replace the current state without creating an undo step (e.g. loading). */
  reset(initial: T): void {
    this.present = initial;
    this.past = [];
    this.future = [];
    this.lastKey = undefined;
    this.inGesture = false;
    this.gestureBase = undefined;
  }

  private record(snapshot: T): void {
    this.past.push(snapshot);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }
}
