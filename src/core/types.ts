/**
 * Data model for MotionMint Studio.
 *
 * Time convention: every time value is in SECONDS.
 *  - `clip.start` / `clip.duration` live in PROJECT time (the timeline).
 *  - `clip.srcIn` lives in SOURCE time (an offset into the media file).
 * The source range a clip plays is [srcIn, srcIn + duration].
 */

export type TrackKind = 'video' | 'overlay' | 'audio';
export type AssetKind = 'image' | 'video' | 'audio';
export type AspectId = '9:16' | '16:9' | '1:1' | '4:5' | '3:4';

/* ----------------------------------------------------------------- assets */

export type PlaceholderStyle = 'aurora' | 'dunes' | 'sunset' | 'grid' | 'rings' | 'stripes';

/** A locally generated visual used by template slots and the sample library. */
export interface PlaceholderSpec {
  style: PlaceholderStyle;
  colors: [string, string, string];
  seed: number;
}

export interface Asset {
  id: string;
  kind: AssetKind;
  name: string;
  mime: string;
  size: number;
  /** Seconds. 0 for still images. */
  duration: number;
  width: number;
  height: number;
  /** Whether a video file is expected to carry an audio stream (best effort). */
  hasAudio: boolean;
  /** Small JPEG data URL used by the media panel and the timeline. */
  thumbnail?: string;
  /** Normalised 0..1 waveform peaks for audio assets. */
  peaks?: number[];
  /** Present for generated visuals: there is no file behind these. */
  placeholder?: PlaceholderSpec;
}

/* ------------------------------------------------------------ clip pieces */

/**
 * Position of a layer's centre relative to the canvas centre, expressed as a
 * fraction of the canvas width (x) / height (y). Rotation is in degrees.
 * `scale` multiplies the natural (fit / fill) size.
 */
export interface Transform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export type FitMode = 'fit' | 'fill';
export type MotionType = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

/** brightness / contrast / saturation: -100..100 (0 = neutral). blur: 0..20. */
export interface Adjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
}

export type TransitionType =
  | 'cut'
  | 'fade'
  | 'dissolve'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'wipe'
  | 'zoom';

export interface TransitionSpec {
  type: TransitionType;
  duration: number;
}

export type AnimationType =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'pop'
  | 'typewriter';

export interface AnimSpec {
  type: AnimationType;
  duration: number;
}

export type TextAlign = 'left' | 'center' | 'right';
export type FontKey = 'sans' | 'serif' | 'display' | 'mono' | 'rounded' | 'script';

export interface TextStyle {
  font: FontKey;
  /** Font size in px on a frame whose short side is 1080px. */
  size: number;
  weight: number;
  italic: boolean;
  color: string;
  align: TextAlign;
  letterSpacing: number;
  lineHeight: number;
  uppercase: boolean;
  strokeColor: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
  boxColor: string;
  /** 0 hides the background box. */
  boxOpacity: number;
  boxPadding: number;
  boxRadius: number;
  /** Wrap width as a fraction of the canvas width. */
  maxWidth: number;
}

export interface BorderSpec {
  /** px on a frame whose short side is 1080px. 0 = none. */
  width: number;
  color: string;
}

/* ------------------------------------------------------------------ clips */

export interface ClipBase {
  id: string;
  /** Project time (seconds) at which the clip starts. */
  start: number;
  /** Length on the timeline in seconds. Always >= MIN_CLIP. */
  duration: number;
  name?: string;
}

/** Marks a clip as a replaceable template slot. */
export interface SlotInfo {
  id: string;
  label: string;
  accepts: 'image' | 'video' | 'any';
  /** false while the slot still shows a generated placeholder. */
  filled: boolean;
}

export interface VisualClip extends ClipBase {
  type: 'video' | 'image';
  assetId: string;
  /** Source time offset (seconds). Always 0 for images. */
  srcIn: number;
  transform: Transform;
  fit: FitMode;
  opacity: number;
  adjust: Adjustments;
  /** Filter preset id ('none' for no preset). */
  filter: string;
  motion: MotionType;
  /** Corner radius as a percentage of the shorter side (0..50). */
  radius: number;
  border: BorderSpec;
  /** Plays over the first `duration` seconds of this clip. */
  transitionIn: TransitionSpec;
  volume: number;
  muted: boolean;
  fadeIn: number;
  fadeOut: number;
  slot?: SlotInfo;
}

export interface AudioClip extends ClipBase {
  type: 'audio';
  assetId: string;
  srcIn: number;
  volume: number;
  muted: boolean;
  fadeIn: number;
  fadeOut: number;
}

export interface TextClip extends ClipBase {
  type: 'text';
  text: string;
  style: TextStyle;
  transform: Transform;
  opacity: number;
  animIn: AnimSpec;
  animOut: AnimSpec;
}

export interface StickerClip extends ClipBase {
  type: 'sticker';
  stickerId: string;
  color: string;
  transform: Transform;
  opacity: number;
  animIn: AnimSpec;
  animOut: AnimSpec;
}

export type Clip = VisualClip | AudioClip | TextClip | StickerClip;
export type ClipType = Clip['type'];

/* ---------------------------------------------------------- track/project */

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  muted: boolean;
  hidden: boolean;
  clips: Clip[];
}

export type FrameRate = 24 | 25 | 30 | 60;

export interface ProjectSettings {
  aspect: AspectId;
  /** Output resolution expressed as the length of the SHORT side in px. */
  resolution: number;
  fps: FrameRate;
  background: string;
}

export const PROJECT_SCHEMA = 1;

export interface Project {
  schema: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: ProjectSettings;
  assets: Asset[];
  tracks: Track[];
  templateId?: string;
}

/** Where a clip lives inside a project. */
export interface ClipLocation {
  track: Track;
  trackIndex: number;
  clip: Clip;
  clipIndex: number;
}

export function isVisualClip(c: Clip): c is VisualClip {
  return c.type === 'video' || c.type === 'image';
}
export function isAudioClip(c: Clip): c is AudioClip {
  return c.type === 'audio';
}
export function isTextClip(c: Clip): c is TextClip {
  return c.type === 'text';
}
export function isStickerClip(c: Clip): c is StickerClip {
  return c.type === 'sticker';
}
/** Clips that reference a media asset. */
export function isMediaClip(c: Clip): c is VisualClip | AudioClip {
  return c.type === 'video' || c.type === 'image' || c.type === 'audio';
}
