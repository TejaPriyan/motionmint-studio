/**
 * Pure render math shared by the live preview and the exporter. Nothing here
 * touches the DOM, so the exact same numbers drive both, and they are unit-tested.
 */
import { getFilter } from './presets.ts';
import type { AnimSpec, MotionType, TransitionType, VisualClip } from './types.ts';
import { clamp, easeInOutCubic, easeOutBack, easeOutCubic, lerp } from './util.ts';

/** CSS filter string for a visual clip (preset + adjustments), sized for the output resolution. */
export function buildFilter(clip: Pick<VisualClip, 'adjust' | 'filter'>, shortSide: number): string {
  const parts: string[] = [];
  const preset = getFilter(clip.filter).css;
  if (preset) parts.push(preset);
  const { brightness, contrast, saturation, blur } = clip.adjust;
  if (brightness) parts.push(`brightness(${(1 + brightness / 100).toFixed(3)})`);
  if (contrast) parts.push(`contrast(${(1 + contrast / 100).toFixed(3)})`);
  if (saturation) parts.push(`saturate(${(1 + saturation / 100).toFixed(3)})`);
  if (blur > 0) parts.push(`blur(${((blur * shortSide) / 1080).toFixed(2)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

/* ----------------------------------------------------------------- frames */

export interface Frame {
  /** Centre of the clip's frame on the canvas, in output pixels. */
  cx: number;
  cy: number;
  /** Frame (clipping rectangle) size in output pixels, before rotation. */
  w: number;
  h: number;
  rotation: number;
  /** Size at which the media is drawn inside the frame. */
  drawW: number;
  drawH: number;
}

/**
 * Geometry of a visual clip on a W x H canvas.
 *  - fit:  the frame IS the media, scaled to sit inside the canvas.
 *  - fill: the frame has the canvas' aspect ratio and the media covers it (cropping).
 * `transform.scale` scales the frame; the media follows.
 */
export function visualFrame(clip: Pick<VisualClip, 'fit' | 'transform'>, srcW: number, srcH: number, W: number, H: number): Frame {
  const t = clip.transform;
  const sw = Math.max(1, srcW);
  const sh = Math.max(1, srcH);
  let w: number;
  let h: number;
  let drawW: number;
  let drawH: number;
  if (clip.fit === 'fill') {
    w = W * t.scale;
    h = H * t.scale;
    const s = Math.max(w / sw, h / sh);
    drawW = sw * s;
    drawH = sh * s;
  } else {
    const s = Math.min(W / sw, H / sh) * t.scale;
    w = sw * s;
    h = sh * s;
    drawW = w;
    drawH = h;
  }
  return { cx: W / 2 + t.x * W, cy: H / 2 + t.y * H, w, h, rotation: t.rotation, drawW, drawH };
}

/** Slow zoom / pan applied to the media INSIDE its frame ("Ken Burns"). */
export function motionState(motion: MotionType, progress: number): { scale: number; dx: number; dy: number } {
  const p = clamp(progress, 0, 1);
  switch (motion) {
    case 'zoom-in':
      return { scale: 1 + 0.14 * p, dx: 0, dy: 0 };
    case 'zoom-out':
      return { scale: 1.14 - 0.14 * p, dx: 0, dy: 0 };
    case 'pan-left':
      return { scale: 1.12, dx: lerp(0.04, -0.04, p), dy: 0 };
    case 'pan-right':
      return { scale: 1.12, dx: lerp(-0.04, 0.04, p), dy: 0 };
    default:
      return { scale: 1, dx: 0, dy: 0 };
  }
}

/* ------------------------------------------------------------ transitions */

export interface TransitionState {
  /** The previous clip's last frame is drawn underneath while this is true. */
  underlay: boolean;
  underlayAlpha: number;
  underlayDx: number;
  underlayDy: number;
  clipAlpha: number;
  /** Offsets as a fraction of canvas width / height. */
  clipDx: number;
  clipDy: number;
  clipScale: number;
  /** 0..1 reveal from the left edge, or null when no wipe is active. */
  wipe: number | null;
}

const NEUTRAL: TransitionState = { underlay: false, underlayAlpha: 1, underlayDx: 0, underlayDy: 0, clipAlpha: 1, clipDx: 0, clipDy: 0, clipScale: 1, wipe: null };

/**
 * State of a clip's incoming transition at progress `p` (0 at the cut, 1 when
 * done). `hasUnderlay` says whether a previous clip is available to blend from;
 * without one the effect degrades to a reveal over the background.
 */
export function transitionState(type: TransitionType, p: number, hasUnderlay: boolean): TransitionState {
  const x = clamp(p, 0, 1);
  if (type === 'cut' || x >= 1) return NEUTRAL;
  const e = easeInOutCubic(x);
  switch (type) {
    case 'fade':
      if (!hasUnderlay) return { ...NEUTRAL, clipAlpha: e };
      return x < 0.5
        ? { ...NEUTRAL, underlay: true, underlayAlpha: 1 - x * 2, clipAlpha: 0 }
        : { ...NEUTRAL, underlay: false, clipAlpha: (x - 0.5) * 2 };
    case 'dissolve':
      return { ...NEUTRAL, underlay: hasUnderlay, clipAlpha: e };
    case 'slide-left':
      return { ...NEUTRAL, underlay: hasUnderlay, underlayDx: -e, clipDx: 1 - e };
    case 'slide-right':
      return { ...NEUTRAL, underlay: hasUnderlay, underlayDx: e, clipDx: -(1 - e) };
    case 'slide-up':
      return { ...NEUTRAL, underlay: hasUnderlay, underlayDy: -e, clipDy: 1 - e };
    case 'wipe':
      return { ...NEUTRAL, underlay: hasUnderlay, wipe: e };
    case 'zoom':
      return { ...NEUTRAL, underlay: hasUnderlay, clipAlpha: e, clipScale: 1.35 - 0.35 * e };
    default:
      return NEUTRAL;
  }
}

/* ------------------------------------------------------------- animations */

export interface AnimState {
  alpha: number;
  /** Offsets as a fraction of canvas width / height. */
  dx: number;
  dy: number;
  scale: number;
  /** Fraction of the text revealed (typewriter); 1 = all of it. */
  reveal: number;
}

const SLIDE = 0.07;

function entrance(type: AnimSpec['type'], p: number): AnimState {
  const e = easeOutCubic(p);
  const base: AnimState = { alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1 };
  switch (type) {
    case 'fade':
      return { ...base, alpha: e };
    case 'slide-up':
      return { ...base, alpha: e, dy: (1 - e) * SLIDE };
    case 'slide-down':
      return { ...base, alpha: e, dy: -(1 - e) * SLIDE };
    case 'slide-left':
      return { ...base, alpha: e, dx: (1 - e) * SLIDE * 1.4 };
    case 'slide-right':
      return { ...base, alpha: e, dx: -(1 - e) * SLIDE * 1.4 };
    case 'pop':
      return { ...base, alpha: Math.min(1, p * 4), scale: Math.max(0, easeOutBack(p)) };
    case 'typewriter':
      return { ...base, reveal: p };
    default:
      return base;
  }
}

function exit(type: AnimSpec['type'], p: number): AnimState {
  // p = 1 while fully present, 0 when gone. Exits continue in the direction of travel.
  const e = easeOutCubic(p);
  const base: AnimState = { alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1 };
  switch (type) {
    case 'fade':
    case 'typewriter':
      return { ...base, alpha: e };
    case 'slide-up':
      return { ...base, alpha: e, dy: -(1 - e) * SLIDE };
    case 'slide-down':
      return { ...base, alpha: e, dy: (1 - e) * SLIDE };
    case 'slide-left':
      return { ...base, alpha: e, dx: -(1 - e) * SLIDE * 1.4 };
    case 'slide-right':
      return { ...base, alpha: e, dx: (1 - e) * SLIDE * 1.4 };
    case 'pop':
      return { ...base, alpha: Math.min(1, p * 4), scale: e };
    default:
      return base;
  }
}

/** Combined entrance + exit state for a text / sticker clip at local time `lt`. */
export function animationState(duration: number, lt: number, animIn: AnimSpec, animOut: AnimSpec): AnimState {
  // Entrance and exit never overlap: each gets at most half the clip.
  const dIn = animIn.type === 'none' ? 0 : Math.min(animIn.duration, duration / 2);
  const dOut = animOut.type === 'none' ? 0 : Math.min(animOut.duration, duration / 2);
  const a = dIn > 0 ? entrance(animIn.type, clamp(lt / dIn, 0, 1)) : entrance('none', 1);
  const b = dOut > 0 ? exit(animOut.type, clamp((duration - lt) / dOut, 0, 1)) : exit('none', 1);
  return { alpha: a.alpha * b.alpha, dx: a.dx + b.dx, dy: a.dy + b.dy, scale: a.scale * b.scale, reveal: Math.min(a.reveal, b.reveal) };
}

/* ------------------------------------------------------------------ audio */

/** Linear gain for a clip at local time `lt` (volume x mute x fades). */
export function clipGain(clip: { volume: number; muted: boolean; fadeIn: number; fadeOut: number; duration: number }, lt: number): number {
  if (clip.muted) return 0;
  let g = clip.volume;
  if (clip.fadeIn > 0) g *= clamp(lt / clip.fadeIn, 0, 1);
  if (clip.fadeOut > 0) g *= clamp((clip.duration - lt) / clip.fadeOut, 0, 1);
  return Math.max(0, g);
}
