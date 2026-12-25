import { DEFAULT_IMAGE_DURATION, DEFAULT_STICKER_DURATION, DEFAULT_TEXT_DURATION, MIN_CLIP, RESOLUTIONS, FRAME_RATES, getAspect } from './constants.ts';
import { defaultTextStyle, getTextPreset, type TextPreset } from './presets.ts';
import { getSticker } from './stickers.ts';
import {
  PROJECT_SCHEMA,
  isMediaClip,
  type Adjustments,
  type AspectId,
  type Asset,
  type AudioClip,
  type Clip,
  type ClipLocation,
  type FrameRate,
  type Project,
  type StickerClip,
  type TextClip,
  type Track,
  type TrackKind,
  type Transform,
  type VisualClip,
} from './types.ts';
import { clamp, round3, uid } from './util.ts';

export const defaultTransform = (): Transform => ({ x: 0, y: 0, scale: 1, rotation: 0 });
export const defaultAdjust = (): Adjustments => ({ brightness: 0, contrast: 0, saturation: 0, blur: 0 });

const TRACK_NAMES: Record<TrackKind, string> = { video: 'Video', overlay: 'Overlay', audio: 'Audio' };

export function createTrack(kind: TrackKind, name?: string): Track {
  return { id: uid('trk'), kind, name: name ?? TRACK_NAMES[kind], muted: false, hidden: false, clips: [] };
}

export interface BlankProjectOptions {
  name?: string;
  aspect?: AspectId;
  fps?: FrameRate;
  resolution?: number;
  background?: string;
}

/** Top to bottom: overlay (front), main video, audio. */
export function createBlankProject(opts: BlankProjectOptions = {}): Project {
  const now = Date.now();
  return {
    schema: PROJECT_SCHEMA,
    id: uid('prj'),
    name: opts.name ?? 'Untitled project',
    createdAt: now,
    updatedAt: now,
    settings: {
      aspect: opts.aspect ?? '9:16',
      resolution: opts.resolution ?? 1080,
      fps: opts.fps ?? 30,
      background: opts.background ?? '#000000',
    },
    assets: [],
    tracks: [createTrack('overlay'), createTrack('video'), createTrack('audio')],
  };
}

/* ---------------------------------------------------------------- clips */

export function createVisualClip(asset: Asset, start: number, opts: { duration?: number } = {}): VisualClip {
  const isVideo = asset.kind === 'video';
  const natural = isVideo ? Math.max(asset.duration, MIN_CLIP) : DEFAULT_IMAGE_DURATION;
  return {
    id: uid('clip'),
    type: isVideo ? 'video' : 'image',
    assetId: asset.id,
    name: asset.name,
    start: round3(start),
    duration: round3(Math.max(MIN_CLIP, opts.duration ?? natural)),
    srcIn: 0,
    transform: defaultTransform(),
    fit: 'fit',
    opacity: 1,
    adjust: defaultAdjust(),
    filter: 'none',
    motion: 'none',
    radius: 0,
    border: { width: 0, color: '#ffffff' },
    transitionIn: { type: 'cut', duration: 0.5 },
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  };
}

export function createAudioClip(asset: Asset, start: number, opts: { duration?: number } = {}): AudioClip {
  return {
    id: uid('clip'),
    type: 'audio',
    assetId: asset.id,
    name: asset.name,
    start: round3(start),
    duration: round3(Math.max(MIN_CLIP, opts.duration ?? asset.duration)),
    srcIn: 0,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  };
}

export function createTextClip(start: number, opts: { preset?: TextPreset | string; text?: string; duration?: number } = {}): TextClip {
  const preset = typeof opts.preset === 'string' ? getTextPreset(opts.preset) : (opts.preset ?? getTextPreset('clean'));
  return {
    id: uid('clip'),
    type: 'text',
    start: round3(start),
    duration: round3(Math.max(MIN_CLIP, opts.duration ?? DEFAULT_TEXT_DURATION)),
    text: opts.text ?? preset.sample,
    style: { ...defaultTextStyle(), ...preset.style },
    transform: { ...defaultTransform(), y: preset.y },
    opacity: 1,
    animIn: { ...preset.animIn },
    animOut: { ...preset.animOut },
  };
}

export function createStickerClip(stickerId: string, start: number, opts: { duration?: number; color?: string } = {}): StickerClip {
  const def = getSticker(stickerId);
  return {
    id: uid('clip'),
    type: 'sticker',
    stickerId: def.id,
    name: def.name,
    start: round3(start),
    duration: round3(Math.max(MIN_CLIP, opts.duration ?? DEFAULT_STICKER_DURATION)),
    color: opts.color ?? def.defaultColor,
    transform: { ...defaultTransform(), scale: 1 },
    opacity: 1,
    animIn: { type: 'pop', duration: 0.4 },
    animOut: { type: 'fade', duration: 0.3 },
  };
}

/* -------------------------------------------------------------- lookups */

export function clipEnd(c: { start: number; duration: number }): number {
  return round3(c.start + c.duration);
}

export function getProjectDuration(p: Project): number {
  let end = 0;
  for (const t of p.tracks) for (const c of t.clips) end = Math.max(end, c.start + c.duration);
  return round3(end);
}

export function findClip(p: Project, clipId: string | null | undefined): ClipLocation | undefined {
  if (!clipId) return undefined;
  for (let ti = 0; ti < p.tracks.length; ti++) {
    const track = p.tracks[ti]!;
    const ci = track.clips.findIndex((c) => c.id === clipId);
    if (ci >= 0) return { track, trackIndex: ti, clip: track.clips[ci]!, clipIndex: ci };
  }
  return undefined;
}

export function getTrack(p: Project, trackId: string): Track | undefined {
  return p.tracks.find((t) => t.id === trackId);
}

export function getAsset(p: Project, assetId: string): Asset | undefined {
  return p.assets.find((a) => a.id === assetId);
}

export function trackAccepts(kind: TrackKind, clip: Clip): boolean {
  if (kind === 'video') return clip.type === 'video' || clip.type === 'image';
  if (kind === 'audio') return clip.type === 'audio';
  return clip.type === 'text' || clip.type === 'sticker';
}

export function trackKindFor(clip: Clip): TrackKind {
  return clip.type === 'audio' ? 'audio' : clip.type === 'text' || clip.type === 'sticker' ? 'overlay' : 'video';
}

/** Is the clip backed by a finite media file (so its end can't be extended past the source)? */
export function isSourceLimited(clip: Clip, asset: Asset | undefined): boolean {
  if (!isMediaClip(clip) || clip.type === 'image') return false;
  if (!asset || asset.placeholder) return false;
  return asset.kind !== 'image' && asset.duration > 0;
}

/** All clips (any track) active at project time `t`. */
export function clipsAt(p: Project, t: number): { track: Track; clip: Clip }[] {
  const out: { track: Track; clip: Clip }[] = [];
  for (const track of p.tracks) {
    for (const clip of track.clips) {
      if (t >= clip.start - 1e-6 && t < clip.start + clip.duration - 1e-6) out.push({ track, clip });
    }
  }
  return out;
}

/* ---------------------------------------------------- load-time cleanup */

type Loose = Record<string, unknown>;
const isObj = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min = -Infinity, max = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

function sanitizeClip(raw: unknown, kind: TrackKind, assetIds: Set<string>): Clip | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  const base = {
    id: str(raw.id, uid('clip')),
    start: round3(num(raw.start, 0, 0)),
    duration: round3(num(raw.duration, 1, MIN_CLIP)),
    name: typeof raw.name === 'string' ? raw.name : undefined,
  };
  const tf = isObj(raw.transform) ? raw.transform : {};
  const transform: Transform = {
    x: num(tf.x, 0, -5, 5),
    y: num(tf.y, 0, -5, 5),
    scale: num(tf.scale, 1, 0.01, 20),
    rotation: num(tf.rotation, 0, -3600, 3600),
  };
  const anim = (v: unknown, fb: { type: string; duration: number }) => {
    const o = isObj(v) ? v : {};
    return { type: str(o.type, fb.type), duration: num(o.duration, fb.duration, 0, 10) };
  };
  if ((raw.type === 'video' || raw.type === 'image') && kind === 'video') {
    const assetId = str(raw.assetId, '');
    if (!assetIds.has(assetId)) return null;
    const adj = isObj(raw.adjust) ? raw.adjust : {};
    const tr = isObj(raw.transitionIn) ? raw.transitionIn : {};
    const bd = isObj(raw.border) ? raw.border : {};
    const clip: VisualClip = {
      ...base,
      type: raw.type,
      assetId,
      srcIn: num(raw.srcIn, 0, 0),
      transform,
      fit: raw.fit === 'fill' ? 'fill' : 'fit',
      opacity: num(raw.opacity, 1, 0, 1),
      adjust: {
        brightness: num(adj.brightness, 0, -100, 100),
        contrast: num(adj.contrast, 0, -100, 100),
        saturation: num(adj.saturation, 0, -100, 100),
        blur: num(adj.blur, 0, 0, 40),
      },
      filter: str(raw.filter, 'none'),
      motion: (['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right'] as const).find((m) => m === raw.motion) ?? 'none',
      radius: num(raw.radius, 0, 0, 50),
      border: { width: num(bd.width, 0, 0, 200), color: str(bd.color, '#ffffff') },
      transitionIn: {
        type: (['cut', 'fade', 'dissolve', 'slide-left', 'slide-right', 'slide-up', 'wipe', 'zoom'] as const).find((t) => t === tr.type) ?? 'cut',
        duration: num(tr.duration, 0.5, 0, 5),
      },
      volume: num(raw.volume, 1, 0, 2),
      muted: bool(raw.muted, false),
      fadeIn: num(raw.fadeIn, 0, 0, 30),
      fadeOut: num(raw.fadeOut, 0, 0, 30),
    };
    if (isObj(raw.slot)) {
      clip.slot = {
        id: str(raw.slot.id, uid('slot')),
        label: str(raw.slot.label, 'Media'),
        accepts: raw.slot.accepts === 'image' || raw.slot.accepts === 'video' ? raw.slot.accepts : 'any',
        filled: bool(raw.slot.filled, false),
      };
    }
    return clip;
  }
  if (raw.type === 'audio' && kind === 'audio') {
    const assetId = str(raw.assetId, '');
    if (!assetIds.has(assetId)) return null;
    return {
      ...base,
      type: 'audio',
      assetId,
      srcIn: num(raw.srcIn, 0, 0),
      volume: num(raw.volume, 1, 0, 2),
      muted: bool(raw.muted, false),
      fadeIn: num(raw.fadeIn, 0, 0, 30),
      fadeOut: num(raw.fadeOut, 0, 0, 30),
    };
  }
  if (raw.type === 'text' && kind === 'overlay') {
    const st = isObj(raw.style) ? raw.style : {};
    const def = defaultTextStyle();
    const style = { ...def };
    for (const k of Object.keys(def) as (keyof typeof def)[]) {
      const v = st[k];
      if (typeof v === typeof def[k]) (style as Record<string, unknown>)[k] = v;
    }
    return {
      ...base,
      type: 'text',
      text: str(raw.text, ''),
      style,
      transform,
      opacity: num(raw.opacity, 1, 0, 1),
      animIn: anim(raw.animIn, { type: 'none', duration: 0.5 }) as TextClip['animIn'],
      animOut: anim(raw.animOut, { type: 'none', duration: 0.5 }) as TextClip['animOut'],
    };
  }
  if (raw.type === 'sticker' && kind === 'overlay') {
    return {
      ...base,
      type: 'sticker',
      stickerId: getSticker(str(raw.stickerId, '')).id,
      color: str(raw.color, '#ffffff'),
      transform,
      opacity: num(raw.opacity, 1, 0, 1),
      animIn: anim(raw.animIn, { type: 'none', duration: 0.4 }) as StickerClip['animIn'],
      animOut: anim(raw.animOut, { type: 'none', duration: 0.4 }) as StickerClip['animOut'],
    };
  }
  return null;
}

const DATA_IMAGE_RE = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
const MAX_THUMBNAIL_LENGTH = 2_000_000;
const PLACEHOLDER_STYLES = new Set<string>(['aurora', 'dunes', 'sunset', 'grid', 'rings', 'stripes']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

/** Allows only safe raster base64 data URLs to block external beacons or CSS/SVG injection. */
export function sanitizeDataImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_THUMBNAIL_LENGTH) return undefined;
  return DATA_IMAGE_RE.test(value) ? value : undefined;
}

/** Validates a placeholder spec so malformed imports cannot crash canvas rendering. */
export function sanitizePlaceholder(raw: unknown): Asset['placeholder'] {
  if (!isObj(raw)) return undefined;
  if (typeof raw.style !== 'string' || !PLACEHOLDER_STYLES.has(raw.style)) return undefined;
  if (!Array.isArray(raw.colors) || raw.colors.length !== 3) return undefined;
  if (!raw.colors.every((c) => typeof c === 'string' && HEX_COLOR_RE.test(c))) return undefined;
  if (typeof raw.seed !== 'number' || !Number.isFinite(raw.seed)) return undefined;
  return {
    style: raw.style as NonNullable<Asset['placeholder']>['style'],
    colors: [raw.colors[0] as string, raw.colors[1] as string, raw.colors[2] as string],
    seed: raw.seed,
  };
}

/**
 * Repairs project data read back from storage so a damaged or older record
 * can never crash the editor. Unknown / invalid clips are dropped.
 */
export function normalizeProject(raw: unknown): Project {
  if (!isObj(raw)) throw new Error('Project data is not valid.');
  const blank = createBlankProject();
  const s = isObj(raw.settings) ? raw.settings : {};
  const aspect = getAspect(str(s.aspect, blank.settings.aspect) as AspectId).id;
  const resolution = (RESOLUTIONS as readonly number[]).includes(s.resolution as number) ? (s.resolution as number) : 1080;
  const fps = (FRAME_RATES as number[]).includes(s.fps as number) ? (s.fps as FrameRate) : 30;
  const assets: Asset[] = [];
  const rawAssets = Array.isArray(raw.assets) ? raw.assets : [];
  for (const a of rawAssets) {
    if (!isObj(a) || typeof a.id !== 'string') continue;
    const kind = a.kind === 'video' || a.kind === 'audio' ? a.kind : 'image';
    assets.push({
      id: a.id,
      kind,
      name: str(a.name, 'Untitled'),
      mime: str(a.mime, ''),
      size: num(a.size, 0, 0),
      duration: num(a.duration, 0, 0),
      width: num(a.width, 0, 0),
      height: num(a.height, 0, 0),
      hasAudio: bool(a.hasAudio, kind !== 'image'),
      thumbnail: sanitizeDataImageUrl(a.thumbnail),
      peaks: Array.isArray(a.peaks) ? a.peaks.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : undefined,
      placeholder: sanitizePlaceholder(a.placeholder),
    });
  }
  const assetIds = new Set(assets.map((a) => a.id));
  const tracks: Track[] = [];
  for (const t of Array.isArray(raw.tracks) ? raw.tracks : []) {
    if (!isObj(t)) continue;
    const kind: TrackKind = t.kind === 'audio' || t.kind === 'overlay' ? t.kind : 'video';
    const clips: Clip[] = [];
    for (const c of Array.isArray(t.clips) ? t.clips : []) {
      const clip = sanitizeClip(c, kind, assetIds);
      if (clip) clips.push(clip);
    }
    clips.sort((a, b) => a.start - b.start);
    tracks.push({ id: str(t.id, uid('trk')), kind, name: str(t.name, TRACK_NAMES[kind]), muted: bool(t.muted, false), hidden: bool(t.hidden, false), clips });
  }
  if (!tracks.some((t) => t.kind === 'video')) tracks.push(createTrack('video'));
  return {
    schema: PROJECT_SCHEMA,
    id: str(raw.id, blank.id),
    name: str(raw.name, 'Untitled project'),
    createdAt: num(raw.createdAt, Date.now(), 0),
    updatedAt: num(raw.updatedAt, Date.now(), 0),
    settings: { aspect, resolution, fps, background: str(s.background, '#000000') },
    assets,
    tracks,
    templateId: typeof raw.templateId === 'string' ? raw.templateId : undefined,
  };
}
