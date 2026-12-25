import { clipsAt, getAsset } from '../core/project.ts';
import { adjacentPrevious } from '../core/timeline.ts';
import type { Asset, AudioClip, Project, VisualClip } from '../core/types.ts';
import { isVisualClip } from '../core/types.ts';
import { clamp } from '../core/util.ts';
import { getPlaceholderCanvas } from '../media/placeholders.ts';
import type { AudioRouter } from './audio.ts';
import type { SourceFrame } from './compositor.ts';

export interface UrlSource {
  getUrl(assetId: string): string | undefined;
  isMissing(assetId: string): boolean;
}

interface ImageEntry {
  source: CanvasImageSource;
  w: number;
  h: number;
  ready: boolean;
  failed: boolean;
  url: string;
}
interface VideoEntry {
  el: HTMLVideoElement;
  url: string;
  lastUsed: number;
  /** Small copy of the last good frame, shown while the element re-seeks. */
  snap: HTMLCanvasElement | null;
}
interface AudioEntry {
  el: HTMLAudioElement;
  url: string;
  lastUsed: number;
}

const MAX_IDLE_ELEMENTS = 6;
const MAX_END_FRAMES = 8;
const MAX_IMAGE_SIDE = 4096;

function once(target: EventTarget, event: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(event, ok);
      target.removeEventListener('error', fail);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${event}`));
    }, ms);
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error(`Media error while waiting for ${event}`));
    };
    target.addEventListener(event, ok, { once: true });
    target.addEventListener('error', fail, { once: true });
  });
}

export function seekVideo(el: HTMLVideoElement, time: number, ms = 12000): Promise<void> {
  const maxT = Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.001) : Infinity;
  const t = Math.min(Math.max(0, time), maxT);
  if (el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - t) < 0.0005) return Promise.resolve();
  const wait = once(el, 'seeked', ms);
  el.currentTime = t;
  return wait;
}

/**
 * Loads and caches everything the compositor draws from: images, one
 * <video> element per video clip, <audio> elements, and snapshots of a clip's
 * last frame for transitions. Elements are created lazily and pruned.
 */
export class ResourceManager {
  private images = new Map<string, ImageEntry>();
  private videos = new Map<string, VideoEntry>();
  private audios = new Map<string, AudioEntry>();
  private endFrames = new Map<string, SourceFrame>();
  private inflight = new Map<string, Promise<SourceFrame | null>>();
  private disposed = false;
  private readonly getProject: () => Project;
  private readonly library: UrlSource;
  private readonly onChange: () => void;
  private readonly router: AudioRouter | null;
  private readonly silent: boolean;

  /** `silent` creates muted elements that are never routed to speakers (export). */
  constructor(deps: { getProject: () => Project; library: UrlSource; onChange?: () => void; router?: AudioRouter | null; silent?: boolean }) {
    this.getProject = deps.getProject;
    this.library = deps.library;
    this.onChange = deps.onChange ?? (() => undefined);
    this.router = deps.router ?? null;
    this.silent = deps.silent ?? false;
  }

  /* ----------------------------------------------------------------- images */

  getImage(asset: Asset): SourceFrame | null {
    if (asset.placeholder) {
      let e = this.images.get(asset.id);
      if (!e) {
        const c = getPlaceholderCanvas(asset.placeholder, asset.width || 1280, asset.height || 720);
        e = { source: c, w: c.width, h: c.height, ready: true, failed: false, url: '' };
        this.images.set(asset.id, e);
      }
      return { drawable: e.source, width: e.w, height: e.h };
    }
    const url = this.library.getUrl(asset.id);
    if (!url) return null;
    let e = this.images.get(asset.id);
    if (!e || e.url !== url) {
      if (e && typeof ImageBitmap !== 'undefined' && e.source instanceof ImageBitmap) e.source.close();
      const img = new Image();
      img.decoding = 'async';
      const entry: ImageEntry = { source: img, w: 0, h: 0, ready: false, failed: false, url };
      img.onload = () => {
        if (this.images.get(asset.id) !== entry) return;
        entry.ready = true;
        entry.w = img.naturalWidth;
        entry.h = img.naturalHeight;
        const longSide = Math.max(entry.w, entry.h);
        if (longSide > MAX_IMAGE_SIDE && typeof createImageBitmap === 'function') {
          const s = MAX_IMAGE_SIDE / longSide;
          createImageBitmap(img, { resizeWidth: Math.round(entry.w * s), resizeHeight: Math.round(entry.h * s), resizeQuality: 'high' })
            .then((bmp) => {
              if (this.disposed || this.images.get(asset.id) !== entry) return bmp.close();
              entry.source = bmp;
              entry.w = bmp.width;
              entry.h = bmp.height;
              this.onChange();
            })
            .catch(() => undefined);
        }
        this.onChange();
      };
      img.onerror = () => {
        if (this.images.get(asset.id) !== entry) return;
        entry.failed = true;
        this.onChange();
      };
      img.src = url;
      this.images.set(asset.id, entry);
      e = entry;
    }
    return e.ready ? { drawable: e.source, width: e.w, height: e.h } : null;
  }

  async ensureImage(asset: Asset): Promise<SourceFrame | null> {
    const first = this.getImage(asset);
    if (first || asset.placeholder) return first;
    const e = this.images.get(asset.id);
    if (!e || e.failed) return null;
    if (e.source instanceof HTMLImageElement) {
      try {
        await e.source.decode();
        if (e.source.naturalWidth > 0 && e.source.naturalHeight > 0 && !e.ready) {
          e.ready = true;
          e.w = e.source.naturalWidth;
          e.h = e.source.naturalHeight;
        }
      } catch {
        e.failed = true;
        return null;
      }
    }
    return this.getImage(asset);
  }

  /* ----------------------------------------------------------------- video */

  getVideoElement(clip: VisualClip, asset: Asset): HTMLVideoElement | null {
    const url = this.library.getUrl(asset.id);
    if (!url) return null;
    let e = this.videos.get(clip.id);
    if (e && e.url !== url) {
      this.disposeVideo(clip.id);
      e = undefined;
    }
    if (!e) {
      const el = document.createElement('video');
      el.preload = 'auto';
      el.playsInline = true;
      el.muted = this.silent;
      el.src = url;
      const entry: VideoEntry = { el, url, lastUsed: performance.now(), snap: null };
      const refresh = () => {
        if (el.readyState >= 2 && !el.seeking) this.captureSnap(entry);
        this.onChange();
      };
      el.addEventListener('loadeddata', refresh);
      el.addEventListener('seeked', refresh);
      el.addEventListener('canplay', () => this.onChange());
      if (!this.silent) this.router?.attach(el);
      this.videos.set(clip.id, entry);
      e = entry;
    }
    e.lastUsed = performance.now();
    return e.el;
  }

  private captureSnap(entry: VideoEntry) {
    const el = entry.el;
    if (!el.videoWidth) return;
    try {
      const scale = Math.min(1, 640 / Math.max(el.videoWidth, el.videoHeight));
      const c = entry.snap ?? document.createElement('canvas');
      c.width = Math.max(1, Math.round(el.videoWidth * scale));
      c.height = Math.max(1, Math.round(el.videoHeight * scale));
      c.getContext('2d')?.drawImage(el, 0, 0, c.width, c.height);
      entry.snap = c;
    } catch {
      /* ignore: snapshot is only a flicker-avoidance nicety */
    }
  }

  getFrame(clip: VisualClip): SourceFrame | null {
    const asset = getAsset(this.getProject(), clip.assetId);
    if (!asset) return null;
    if (clip.type === 'image' || asset.kind === 'image') return this.getImage(asset);
    const el = this.getVideoElement(clip, asset);
    if (!el) return null;
    if (el.readyState >= 2 && el.videoWidth > 0) return { drawable: el, width: el.videoWidth, height: el.videoHeight };
    const snap = this.videos.get(clip.id)?.snap;
    return snap ? { drawable: snap, width: snap.width, height: snap.height } : null;
  }

  /* ------------------------------------------------------------ end frames */

  getEndFrame(clip: VisualClip): SourceFrame | null {
    const asset = getAsset(this.getProject(), clip.assetId);
    if (!asset) return null;
    if (clip.type === 'image' || asset.kind === 'image') return this.getImage(asset);
    const key = this.endKey(clip);
    const hit = this.endFrames.get(key);
    if (hit) return hit;
    void this.ensureEndFrame(clip);
    return null;
  }

  private endKey(clip: VisualClip): string {
    return `${clip.assetId}|${(clip.srcIn + clip.duration).toFixed(3)}`;
  }

  /** Snapshot of the clip's last frame, taken on a throwaway element so playback is never disturbed. */
  ensureEndFrame(clip: VisualClip): Promise<SourceFrame | null> {
    const asset = getAsset(this.getProject(), clip.assetId);
    if (!asset) return Promise.resolve(null);
    if (clip.type === 'image' || asset.kind === 'image') return this.ensureImage(asset);
    const key = this.endKey(clip);
    const hit = this.endFrames.get(key);
    if (hit) return Promise.resolve(hit);
    const running = this.inflight.get(key);
    if (running) return running;
    const url = this.library.getUrl(asset.id);
    if (!url) return Promise.resolve(null);
    const job = (async (): Promise<SourceFrame | null> => {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      try {
        v.src = url;
        await once(v, 'loadeddata', 15000);
        if (!v.videoWidth || !v.videoHeight) return null;
        const last = Math.max(0, Math.min(asset.duration > 0 ? asset.duration - 0.05 : Infinity, clip.srcIn + clip.duration - 0.04));
        await seekVideo(v, last);
        const scale = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(v.videoWidth * scale));
        c.height = Math.max(1, Math.round(v.videoHeight * scale));
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        const frame: SourceFrame = { drawable: c, width: c.width, height: c.height };
        if (this.endFrames.size >= MAX_END_FRAMES) this.endFrames.delete(this.endFrames.keys().next().value as string);
        if (!this.disposed) this.endFrames.set(key, frame);
        this.onChange();
        return frame;
      } catch {
        return null;
      } finally {
        v.removeAttribute('src');
        v.load();
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, job);
    return job;
  }

  /* ----------------------------------------------------------------- audio */

  getAudioElement(clip: AudioClip, asset: Asset): HTMLAudioElement | null {
    const url = this.library.getUrl(asset.id);
    if (!url) return null;
    let e = this.audios.get(clip.id);
    if (e && e.url !== url) {
      this.disposeAudio(clip.id);
      e = undefined;
    }
    if (!e) {
      const el = new Audio();
      el.preload = 'auto';
      el.src = url;
      this.router?.attach(el);
      e = { el, url, lastUsed: performance.now() };
      this.audios.set(clip.id, e);
    }
    e.lastUsed = performance.now();
    return e.el;
  }

  /** Existing elements only (used to pause everything without creating new ones). */
  forEachMedia(fn: (el: HTMLMediaElement, clipId: string) => void) {
    for (const [id, e] of this.videos) fn(e.el, id);
    for (const [id, e] of this.audios) fn(e.el, id);
  }

  /* ------------------------------------------------------------ housekeeping */

  /** Drop idle media elements (keeps decoders and memory bounded on long timelines). */
  prune(keep: Set<string>) {
    const now = performance.now();
    const idle = (m: Map<string, { lastUsed: number }>) => [...m.entries()].filter(([id, e]) => !keep.has(id) && now - e.lastUsed > 4000).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    const total = this.videos.size + this.audios.size;
    if (total <= MAX_IDLE_ELEMENTS) return;
    let excess = total - MAX_IDLE_ELEMENTS;
    for (const [id] of idle(this.videos)) {
      if (excess-- <= 0) return;
      this.disposeVideo(id);
    }
    for (const [id] of idle(this.audios)) {
      if (excess-- <= 0) return;
      this.disposeAudio(id);
    }
  }

  private disposeVideo(id: string) {
    const e = this.videos.get(id);
    if (!e) return;
    this.router?.detach(e.el);
    e.el.pause();
    e.el.removeAttribute('src');
    e.el.load();
    this.videos.delete(id);
  }
  private disposeAudio(id: string) {
    const e = this.audios.get(id);
    if (!e) return;
    this.router?.detach(e.el);
    e.el.pause();
    e.el.removeAttribute('src');
    e.el.load();
    this.audios.delete(id);
  }

  dispose() {
    this.disposed = true;
    for (const id of [...this.videos.keys()]) this.disposeVideo(id);
    for (const id of [...this.audios.keys()]) this.disposeAudio(id);
    for (const e of this.images.values()) if (typeof ImageBitmap !== 'undefined' && e.source instanceof ImageBitmap) e.source.close();
    this.images.clear();
    this.endFrames.clear();
  }

  /* ----------------------------------------------- deterministic (export) */

  /**
   * Makes every source needed for the frame at time `t` ready: images decoded,
   * video elements seeked to the exact source time, transition end-frames captured.
   */
  async prepareFrame(project: Project, t: number): Promise<void> {
    const jobs: Promise<unknown>[] = [];
    for (const { track, clip } of clipsAt(project, t)) {
      if (!isVisualClip(clip)) continue;
      const asset = getAsset(project, clip.assetId);
      if (!asset) continue;
      if (clip.type === 'image' || asset.kind === 'image') jobs.push(this.ensureImage(asset));
      else {
        const el = this.getVideoElement(clip, asset);
        if (el) {
          const src = clamp(clip.srcIn + (t - clip.start), 0, Math.max(0, (asset.duration || Infinity) - 0.02));
          jobs.push(
            (async () => {
              if (el.readyState < 1) await once(el, 'loadedmetadata', 20000);
              await seekVideo(el, src);
            })(),
          );
        }
      }
      const tr = clip.transitionIn;
      if (tr.type !== 'cut' && t - clip.start < Math.min(tr.duration, clip.duration)) {
        const prev = adjacentPrevious(track, clip);
        if (prev && isVisualClip(prev)) jobs.push(this.ensureEndFrame(prev));
      }
    }
    await Promise.all(jobs);
  }
}
