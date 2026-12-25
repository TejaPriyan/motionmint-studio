import { outputSize } from '../core/constants.ts';
import { clipGain } from '../core/effects.ts';
import { getAsset, getProjectDuration } from '../core/project.ts';
import { adjacentPrevious } from '../core/timeline.ts';
import type { Project } from '../core/types.ts';
import { isVisualClip } from '../core/types.ts';
import { clamp } from '../core/util.ts';
import type { MediaLibrary } from '../media/library.ts';
import { AudioRouter } from './audio.ts';
import { renderFrame, type RenderEnv } from './compositor.ts';
import { ResourceManager } from './resources.ts';

const LOOKAHEAD = 1.5;

/**
 * Real-time preview. Owns the playhead time, drives the canvas, and keeps the
 * <video>/<audio> elements in sync with the timeline. The React UI only
 * observes it (`subscribe`) and calls play / pause / seek.
 */
export class Player {
  time = 0;
  playing = false;
  volume = 1;
  muted = false;
  looping = false;
  readonly router: AudioRouter;
  readonly resources: ResourceManager;
  private readonly getProject: () => Project;
  private readonly library: MediaLibrary;
  private readonly fixedSize: { width: number; height: number } | null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 0;
  private height = 0;
  private layoutAspect = '';
  private raf = 0;
  private lastTs = 0;
  private renderPending = false;
  private forceSync = false;
  private playPending = new WeakSet<HTMLMediaElement>();
  private disposed = false;
  private listeners = new Set<() => void>();

  /**
   * `fixedSize` renders at an exact pixel size (used when recording an export);
   * `router` lets the exporter capture the audio instead of playing it aloud.
   */
  constructor(deps: { getProject: () => Project; library: MediaLibrary; fixedSize?: { width: number; height: number }; router?: AudioRouter }) {
    this.getProject = deps.getProject;
    this.library = deps.library;
    this.fixedSize = deps.fixedSize ?? null;
    this.router = deps.router ?? new AudioRouter();
    this.resources = new ResourceManager({ getProject: deps.getProject, library: deps.library, onChange: () => this.invalidate(), router: this.router });
  }

  /* ---------------------------------------------------------- observation */

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getTime = (): number => this.time;
  isPlaying = (): boolean => this.playing;
  private emit() {
    for (const l of this.listeners) l();
  }

  /** Pixel size the preview canvas is currently rendered at. */
  getRenderSize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  /* --------------------------------------------------------------- canvas */

  attachCanvas(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;
    this.layoutAspect = '';
    this.resize();
  }

  /** Re-measure the canvas box and pick a render resolution matching the project's aspect ratio. */
  resize() {
    const canvas = this.canvas;
    if (!canvas) return;
    const project = this.getProject();
    let size = this.fixedSize;
    if (!size) {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const short = clamp(Math.round(Math.min(rect.width, rect.height) * dpr) || 540, 240, 1080);
      size = outputSize(project.settings.aspect, short);
    }
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    this.width = size.width;
    this.height = size.height;
    this.layoutAspect = project.settings.aspect;
    this.invalidate();
  }

  /** Ask for a repaint (paused state). While playing the loop repaints every frame anyway. */
  invalidate = () => {
    if (this.disposed || this.playing || this.renderPending || !this.canvas) return;
    this.renderPending = true;
    requestAnimationFrame(() => {
      this.renderPending = false;
      if (!this.disposed) this.renderNow();
    });
  };

  private env(): RenderEnv {
    return {
      width: this.width,
      height: this.height,
      getFrame: (c) => this.resources.getFrame(c),
      getEndFrame: (c) => this.resources.getEndFrame(c),
      isMissing: (id) => this.library.isMissing(id),
    };
  }

  renderNow() {
    const ctx = this.ctx;
    const project = this.getProject();
    if (!ctx || !this.canvas) return;
    if (this.layoutAspect !== project.settings.aspect) this.resize();
    const dur = getProjectDuration(project);
    const t = clamp(this.time, 0, Math.max(0, dur - 0.001));
    this.syncMedia(project, t);
    renderFrame(ctx, project, t, this.env());
  }

  /* ---------------------------------------------------------- media sync */

  private syncMedia(project: Project, t: number) {
    const keep = new Set<string>();
    const forced = this.forceSync;
    this.forceSync = false;
    this.router.setMaster(this.muted ? 0 : this.volume);
    for (const track of project.tracks) {
      if (track.kind === 'overlay') continue;
      for (const clip of track.clips) {
        if (clip.type !== 'video' && clip.type !== 'audio') continue;
        const asset = getAsset(project, clip.assetId);
        if (!asset) continue;
        const active = t >= clip.start - 1e-6 && t < clip.start + clip.duration - 1e-6;
        const soon = this.playing && !active && clip.start > t && clip.start - t < LOOKAHEAD;
        if (!active && !soon) continue;
        const el = clip.type === 'audio' ? this.resources.getAudioElement(clip, asset) : this.resources.getVideoElement(clip, asset);
        if (!el) continue;
        keep.add(clip.id);
        if (soon) {
          // Park the upcoming clip on its first frame so the cut is instant.
          if (el.paused && Math.abs(el.currentTime - clip.srcIn) > 0.1) el.currentTime = clip.srcIn;
          this.router.setGain(el, 0);
          continue;
        }
        const lt = t - clip.start;
        const maxSrc = Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.005) : Infinity;
        const want = Math.min(clip.srcIn + lt, maxSrc);
        this.router.setGain(el, track.muted ? 0 : clipGain(clip, lt));
        if (this.playing) {
          if (el.paused) {
            if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want;
            if (!this.playPending.has(el)) {
              this.playPending.add(el);
              el.play()
                .catch(() => undefined)
                .finally(() => this.playPending.delete(el));
            }
          } else if (Math.abs(el.currentTime - want) > (forced ? 0.04 : 0.3)) {
            el.currentTime = want;
          }
        } else {
          if (!el.paused) el.pause();
          if (clip.type === 'video' && Math.abs(el.currentTime - want) > 0.015) el.currentTime = want;
        }
      }
      // Warm the "last frame of the previous clip" snapshot for upcoming transitions.
      if (this.playing && track.kind === 'video') {
        for (const clip of track.clips) {
          if (!isVisualClip(clip) || clip.transitionIn.type === 'cut') continue;
          if (clip.start > t && clip.start - t < 2.5) {
            const prev = adjacentPrevious(track, clip);
            if (prev && isVisualClip(prev)) this.resources.getEndFrame(prev);
          }
        }
      }
    }
    this.resources.forEachMedia((el, id) => {
      if (!keep.has(id) && !el.paused) el.pause();
    });
    this.resources.prune(keep);
  }

  /* -------------------------------------------------------------- control */

  seek(t: number) {
    const dur = getProjectDuration(this.getProject());
    this.time = clamp(t, 0, dur);
    this.forceSync = true;
    this.emit();
    if (this.playing) return;
    this.invalidate();
  }

  play() {
    if (this.playing || this.disposed) return;
    const dur = getProjectDuration(this.getProject());
    if (dur <= 0) return;
    if (this.time >= dur - 0.03) this.time = 0;
    this.playing = true;
    void this.router.resume();
    this.lastTs = performance.now();
    this.emit();
    this.raf = requestAnimationFrame(this.loop);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.resources.forEachMedia((el) => el.pause());
    this.emit();
    this.invalidate();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  setVolume(v: number) {
    this.volume = clamp(v, 0, 1);
    this.router.setMaster(this.muted ? 0 : this.volume);
    this.emit();
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.router.setMaster(this.muted ? 0 : this.volume);
    this.emit();
  }
  setLooping(loop: boolean) {
    if (this.looping === loop) return;
    this.looping = loop;
    this.emit();
  }

  private loop = (ts: number) => {
    if (!this.playing || this.disposed) return;
    const dt = clamp((ts - this.lastTs) / 1000, 0, 0.1);
    this.lastTs = ts;
    const dur = getProjectDuration(this.getProject());
    this.time += dt;
    if (this.time >= dur) {
      if (this.looping && dur > 0) {
        this.time = 0;
        this.forceSync = true;
        this.renderNow();
        this.emit();
        this.raf = requestAnimationFrame(this.loop);
        return;
      }
      this.time = dur;
      this.playing = false;
      this.renderNow();
      this.resources.forEachMedia((el) => el.pause());
      this.emit();
      return;
    }
    this.renderNow();
    this.emit();
    this.raf = requestAnimationFrame(this.loop);
  };

  dispose() {
    this.disposed = true;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.listeners.clear();
    this.resources.dispose();
    this.router.dispose();
    this.canvas = null;
    this.ctx = null;
  }
}
