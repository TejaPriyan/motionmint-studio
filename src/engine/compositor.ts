/**
 * The compositor draws ONE frame of a project onto a canvas. The live preview
 * and the exporter both call `renderFrame`, which is why what you see is what
 * you export. It is synchronous: the caller supplies already-decoded sources.
 */
import { animationState, buildFilter, motionState, transitionState, visualFrame } from '../core/effects.ts';
import { getAsset, clipEnd } from '../core/project.ts';
import { getSticker } from '../core/stickers.ts';
import { adjacentPrevious } from '../core/timeline.ts';
import type { Project, StickerClip, TextClip, Track, VisualClip } from '../core/types.ts';
import { isVisualClip } from '../core/types.ts';
import { clamp } from '../core/util.ts';
import { drawTextBlock, layoutText, type Ctx2D } from './textLayout.ts';

export interface SourceFrame {
  drawable: CanvasImageSource;
  width: number;
  height: number;
}

export interface RenderEnv {
  /** Output canvas size in pixels. */
  width: number;
  height: number;
  /** Current picture for a visual clip, or null while it is still loading. */
  getFrame(clip: VisualClip): SourceFrame | null;
  /** Last picture of `clip` (used as the outgoing side of the next clip's transition). */
  getEndFrame(clip: VisualClip): SourceFrame | null;
  /** True when the clip's media file could not be restored from storage. */
  isMissing?(assetId: string): boolean;
}

/** Safari does not implement ctx.filter; detect it once so the UI can say so honestly. */
export const supportsCanvasFilter: boolean = (() => {
  try {
    if (typeof document === 'undefined') return true;
    const ctx = document.createElement('canvas').getContext('2d');
    return !!ctx && 'filter' in ctx;
  } catch {
    return false;
  }
})();

const pathCache = new Map<string, Path2D>();
function getPath(d: string): Path2D {
  let p = pathCache.get(d);
  if (!p) {
    p = new Path2D(d);
    pathCache.set(d, p);
  }
  return p;
}

function roundedRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rr <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/* ------------------------------------------------------------- main entry */

export function renderFrame(ctx: Ctx2D, project: Project, t: number, env: RenderEnv): void {
  const { width: W, height: H } = env;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (supportsCanvasFilter) ctx.filter = 'none';
  ctx.fillStyle = project.settings.background;
  ctx.fillRect(0, 0, W, H);
  // Tracks are listed front-to-back, so paint from the bottom of the list up.
  for (let i = project.tracks.length - 1; i >= 0; i--) {
    const track = project.tracks[i]!;
    if (track.hidden || track.kind === 'audio') continue;
    for (const clip of track.clips) {
      if (t < clip.start - 1e-6 || t >= clip.start + clip.duration - 1e-6) continue;
      if (clip.type === 'video' || clip.type === 'image') drawVisualClip(ctx, track, clip, t, env);
      else if (clip.type === 'text') drawTextClip(ctx, clip, t, env);
      else if (clip.type === 'sticker') drawStickerClip(ctx, clip, t, env);
    }
  }
  ctx.restore();
}

/* ------------------------------------------------------------ visual clips */

interface LayerOpts {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  wipe: number | null;
  progress: number;
}

function drawVisualClip(ctx: Ctx2D, track: Track, clip: VisualClip, t: number, env: RenderEnv) {
  const lt = t - clip.start;
  const tr = clip.transitionIn;
  const dur = tr.type === 'cut' ? 0 : Math.min(tr.duration, clip.duration);
  let state = transitionState('cut', 1, false);
  if (dur > 0 && lt < dur) {
    const prev = adjacentPrevious(track, clip);
    const endFrame = prev && isVisualClip(prev) ? env.getEndFrame(prev) : null;
    state = transitionState(tr.type, lt / dur, !!endFrame);
    if (state.underlay && endFrame && prev && isVisualClip(prev)) {
      drawLayer(ctx, prev, endFrame, { alpha: state.underlayAlpha, dx: state.underlayDx, dy: state.underlayDy, scale: 1, wipe: null, progress: 1 }, env);
    }
  }
  const frame = env.getFrame(clip);
  if (!frame) {
    if (env.isMissing?.(clip.assetId)) drawMissing(ctx, clip, env);
    return;
  }
  if (state.clipAlpha <= 0) return;
  drawLayer(ctx, clip, frame, { alpha: state.clipAlpha, dx: state.clipDx, dy: state.clipDy, scale: state.clipScale, wipe: state.wipe, progress: lt / clip.duration }, env);
}

function drawLayer(ctx: Ctx2D, clip: VisualClip, src: SourceFrame, o: LayerOpts, env: RenderEnv) {
  const { width: W, height: H } = env;
  const f = visualFrame(clip, src.width, src.height, W, H);
  const unit = Math.min(W, H) / 1080;
  ctx.save();
  ctx.globalAlpha = clamp(clip.opacity * o.alpha, 0, 1);
  if (o.wipe !== null) {
    ctx.beginPath();
    ctx.rect(0, 0, W * o.wipe, H);
    ctx.clip();
  }
  ctx.translate(f.cx + o.dx * W, f.cy + o.dy * H);
  if (f.rotation) ctx.rotate((f.rotation * Math.PI) / 180);
  if (o.scale !== 1) ctx.scale(o.scale, o.scale);
  const radius = (clip.radius / 100) * Math.min(f.w, f.h);
  ctx.save();
  roundedRect(ctx, -f.w / 2, -f.h / 2, f.w, f.h, radius);
  ctx.clip();
  const m = motionState(clip.motion, o.progress);
  if (m.dx || m.dy) ctx.translate(m.dx * f.w, m.dy * f.h);
  if (m.scale !== 1) ctx.scale(m.scale, m.scale);
  if (supportsCanvasFilter) {
    const filter = buildFilter(clip, Math.min(W, H));
    if (filter !== 'none') ctx.filter = filter;
  }
  try {
    ctx.drawImage(src.drawable, -f.drawW / 2, -f.drawH / 2, f.drawW, f.drawH);
  } catch {
    /* a source that is not decodable yet is simply skipped for this frame */
  }
  ctx.restore();
  if (clip.border.width > 0) {
    const lw = clip.border.width * unit;
    ctx.lineWidth = lw;
    ctx.strokeStyle = clip.border.color;
    roundedRect(ctx, -f.w / 2 + lw / 2, -f.h / 2 + lw / 2, Math.max(1, f.w - lw), Math.max(1, f.h - lw), Math.max(0, radius - lw / 2));
    ctx.stroke();
  }
  ctx.restore();
}

function drawMissing(ctx: Ctx2D, clip: VisualClip, env: RenderEnv) {
  const { width: W, height: H } = env;
  const f = visualFrame(clip, 1600, 900, W, H);
  ctx.save();
  ctx.translate(f.cx, f.cy);
  ctx.rotate((f.rotation * Math.PI) / 180);
  ctx.beginPath();
  ctx.rect(-f.w / 2, -f.h / 2, f.w, f.h);
  ctx.clip();
  ctx.fillStyle = '#1b2127';
  ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
  ctx.strokeStyle = 'rgba(255,107,107,0.35)';
  ctx.lineWidth = Math.max(2, Math.min(W, H) / 120);
  const step = Math.max(24, Math.min(W, H) / 8);
  for (let x = -f.w; x < f.w + f.h; x += step) {
    ctx.beginPath();
    ctx.moveTo(-f.w / 2 + x, -f.h / 2);
    ctx.lineTo(-f.w / 2 + x - f.h, f.h / 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffb4b4';
  ctx.font = `600 ${Math.max(14, Math.min(W, H) / 22)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Media missing', 0, 0);
  ctx.restore();
}

/* ------------------------------------------------------ text and stickers */

function drawTextClip(ctx: Ctx2D, clip: TextClip, t: number, env: RenderEnv) {
  const { width: W, height: H } = env;
  const a = animationState(clip.duration, t - clip.start, clip.animIn, clip.animOut);
  if (a.alpha <= 0 || a.scale <= 0) return;
  const layout = layoutText(ctx, clip, W, H);
  ctx.save();
  ctx.globalAlpha = clamp(clip.opacity * a.alpha, 0, 1);
  ctx.translate(W / 2 + (clip.transform.x + a.dx) * W, H / 2 + (clip.transform.y + a.dy) * H);
  if (clip.transform.rotation) ctx.rotate((clip.transform.rotation * Math.PI) / 180);
  const s = clip.transform.scale * a.scale;
  ctx.scale(s, s);
  drawTextBlock(ctx, clip, layout, a.reveal);
  ctx.restore();
}

/** Base size of a sticker at scale 1, as a fraction of the canvas short side. */
export const STICKER_BASE = 0.3;

function drawStickerClip(ctx: Ctx2D, clip: StickerClip, t: number, env: RenderEnv) {
  const { width: W, height: H } = env;
  const a = animationState(clip.duration, t - clip.start, clip.animIn, clip.animOut);
  if (a.alpha <= 0 || a.scale <= 0) return;
  const def = getSticker(clip.stickerId);
  const size = Math.min(W, H) * STICKER_BASE * clip.transform.scale * a.scale;
  ctx.save();
  ctx.globalAlpha = clamp(clip.opacity * a.alpha, 0, 1);
  ctx.translate(W / 2 + (clip.transform.x + a.dx) * W, H / 2 + (clip.transform.y + a.dy) * H);
  if (clip.transform.rotation) ctx.rotate((clip.transform.rotation * Math.PI) / 180);
  ctx.scale(size / 100, size / 100);
  ctx.translate(-50, -50);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const layer of def.layers) {
    const color = !layer.color || layer.color === 'primary' ? clip.color : layer.color;
    const path = getPath(layer.d);
    if (layer.mode === 'fill') {
      ctx.fillStyle = color;
      ctx.fill(path, layer.evenOdd ? 'evenodd' : 'nonzero');
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = layer.width ?? 6;
      ctx.stroke(path);
    }
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ bounds */

export interface Bounds {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
}

let measureCtx: Ctx2D | null = null;
function getMeasureCtx(): Ctx2D {
  if (!measureCtx) {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    measureCtx = c.getContext('2d')!;
  }
  return measureCtx;
}

/**
 * On-canvas box of a clip at its resting transform (animations ignored). The
 * preview uses it for the selection outline and drag / scale / rotate handles.
 */
export function clipBounds(project: Project, clip: VisualClip | TextClip | StickerClip, W: number, H: number): Bounds {
  if (clip.type === 'text') {
    const layout = layoutText(getMeasureCtx(), clip, W, H);
    const s = clip.transform.scale;
    return { cx: W / 2 + clip.transform.x * W, cy: H / 2 + clip.transform.y * H, w: layout.boxW * s, h: layout.boxH * s, rotation: clip.transform.rotation };
  }
  if (clip.type === 'sticker') {
    const size = Math.min(W, H) * STICKER_BASE * clip.transform.scale;
    return { cx: W / 2 + clip.transform.x * W, cy: H / 2 + clip.transform.y * H, w: size, h: size, rotation: clip.transform.rotation };
  }
  const asset = getAsset(project, clip.assetId);
  const f = visualFrame(clip, asset?.width || W, asset?.height || H, W, H);
  return { cx: f.cx, cy: f.cy, w: f.w, h: f.h, rotation: f.rotation };
}

/** Time at which the transition from the previous clip is fully done (for UI badges). */
export function transitionEnd(clip: VisualClip): number {
  return clipEnd({ start: clip.start, duration: Math.min(clip.transitionIn.duration, clip.duration) });
}
