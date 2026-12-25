import type {
  AnimationType,
  AnimSpec,
  FontKey,
  MotionType,
  TextStyle,
  TransitionType,
} from './types.ts';

/* ------------------------------------------------------------------ fonts */

/** System font stacks only - nothing is downloaded, so preview == export. */
export const FONTS: Record<FontKey, { label: string; stack: string }> = {
  sans: { label: 'Sans', stack: '"Inter","Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif' },
  serif: { label: 'Serif', stack: 'Georgia,"Times New Roman",Times,serif' },
  display: { label: 'Display', stack: 'Impact,"Haettenschweiler","Arial Narrow Bold","Franklin Gothic Medium","Arial Black",sans-serif' },
  mono: { label: 'Mono', stack: 'ui-monospace,"SF Mono","Cascadia Mono",Consolas,"Liberation Mono",monospace' },
  rounded: { label: 'Rounded', stack: 'ui-rounded,"SF Pro Rounded","Hiragino Maru Gothic ProN","Nunito","Varela Round","Trebuchet MS",sans-serif' },
  script: { label: 'Script', stack: '"Snell Roundhand","Segoe Script","Brush Script MT","Apple Chancery","URW Chancery L",cursive' },
};

export const FONT_KEYS = Object.keys(FONTS) as FontKey[];

/* ------------------------------------------------------------ text styles */

export function defaultTextStyle(): TextStyle {
  return {
    font: 'sans',
    size: 84,
    weight: 700,
    italic: false,
    color: '#ffffff',
    align: 'center',
    letterSpacing: 0,
    lineHeight: 1.15,
    uppercase: false,
    strokeColor: '#000000',
    strokeWidth: 0,
    shadowColor: 'rgba(0,0,0,0.55)',
    shadowBlur: 12,
    boxColor: '#000000',
    boxOpacity: 0,
    boxPadding: 22,
    boxRadius: 14,
    maxWidth: 0.84,
  };
}

export interface TextPreset {
  id: string;
  name: string;
  sample: string;
  style: Partial<TextStyle>;
  /** Vertical position (fraction of canvas height from centre). */
  y: number;
  animIn: AnimSpec;
  animOut: AnimSpec;
}

const a = (type: AnimationType, duration = 0.5): AnimSpec => ({ type, duration });

export const TEXT_PRESETS: TextPreset[] = [
  { id: 'clean', name: 'Clean', sample: 'Your title', style: { font: 'sans', weight: 800, size: 96 }, y: 0, animIn: a('fade'), animOut: a('fade', 0.4) },
  { id: 'impact', name: 'Impact', sample: 'BIG MOMENT', style: { font: 'display', weight: 400, size: 132, uppercase: true, strokeWidth: 8, strokeColor: '#0b0f12', letterSpacing: 2, shadowBlur: 0 }, y: -0.05, animIn: a('pop', 0.45), animOut: a('fade', 0.3) },
  { id: 'neon', name: 'Neon', sample: 'Night out', style: { font: 'rounded', weight: 800, size: 110, color: '#7bffe6', shadowColor: '#2ee6c2', shadowBlur: 34 }, y: 0, animIn: a('fade', 0.6), animOut: a('fade', 0.4) },
  { id: 'label', name: 'Label', sample: 'New collection', style: { font: 'sans', weight: 800, size: 64, color: '#0d1114', boxColor: '#4de3c1', boxOpacity: 1, boxPadding: 26, boxRadius: 12, shadowBlur: 0, uppercase: true, letterSpacing: 3 }, y: 0.1, animIn: a('slide-up', 0.45), animOut: a('fade', 0.3) },
  { id: 'elegant', name: 'Elegant', sample: 'Beautiful day', style: { font: 'serif', weight: 400, italic: true, size: 104, letterSpacing: 2, shadowBlur: 18 }, y: 0, animIn: a('fade', 0.9), animOut: a('fade', 0.7) },
  { id: 'typewriter', name: 'Typewriter', sample: 'Once upon a time...', style: { font: 'mono', weight: 600, size: 62, color: '#e9fff9', boxColor: '#0d1114', boxOpacity: 0.72, boxPadding: 24, boxRadius: 8, shadowBlur: 0, align: 'left' }, y: 0.05, animIn: a('typewriter', 1.4), animOut: a('fade', 0.3) },
  { id: 'pop', name: 'Pop', sample: 'Wow!', style: { font: 'rounded', weight: 800, size: 128, color: '#ffd84d', strokeWidth: 10, strokeColor: '#1a1330', shadowBlur: 0 }, y: -0.08, animIn: a('pop', 0.5), animOut: a('slide-down', 0.3) },
  { id: 'script', name: 'Script', sample: 'with love', style: { font: 'script', weight: 400, size: 130, color: '#ffb4a2', shadowBlur: 16 }, y: 0.02, animIn: a('fade', 0.8), animOut: a('fade', 0.6) },
  { id: 'subtitle', name: 'Subtitle', sample: 'Add your subtitle here', style: { font: 'sans', weight: 600, size: 52, boxColor: '#000000', boxOpacity: 0.6, boxPadding: 20, boxRadius: 10, shadowBlur: 0, maxWidth: 0.86 }, y: 0.36, animIn: a('fade', 0.2), animOut: a('fade', 0.2) },
];

export function getTextPreset(id: string): TextPreset {
  return TEXT_PRESETS.find((p) => p.id === id) ?? TEXT_PRESETS[0]!;
}

/* ---------------------------------------------------------------- filters */

export interface FilterPreset {
  id: string;
  name: string;
  /** CSS filter functions (no blur - blur is a separate adjustment). */
  css: string;
  /** Tint used for the swatch in the UI. */
  swatch: string;
}

export const FILTERS: FilterPreset[] = [
  { id: 'none', name: 'Original', css: '', swatch: '#8a96a0' },
  { id: 'vivid', name: 'Vivid', css: 'saturate(1.35) contrast(1.08)', swatch: '#ff6b6b' },
  { id: 'warm', name: 'Warm', css: 'sepia(0.22) saturate(1.2) hue-rotate(-8deg) brightness(1.03)', swatch: '#ffb36b' },
  { id: 'cool', name: 'Cool', css: 'hue-rotate(12deg) saturate(1.08) brightness(1.03)', swatch: '#6bb8ff' },
  { id: 'mono', name: 'Mono', css: 'grayscale(1) contrast(1.08)', swatch: '#c9d1d6' },
  { id: 'noir', name: 'Noir', css: 'grayscale(1) contrast(1.4) brightness(0.88)', swatch: '#3a4047' },
  { id: 'fade', name: 'Faded', css: 'contrast(0.86) brightness(1.1) saturate(0.82)', swatch: '#d8cfc4' },
  { id: 'vintage', name: 'Vintage', css: 'sepia(0.42) contrast(0.96) saturate(1.15) brightness(1.02)', swatch: '#c79a62' },
  { id: 'dramatic', name: 'Dramatic', css: 'contrast(1.25) saturate(1.1) brightness(0.92)', swatch: '#7a5cff' },
  { id: 'dream', name: 'Dreamy', css: 'brightness(1.1) contrast(0.92) saturate(1.2) hue-rotate(-6deg)', swatch: '#f7a8e8' },
];

export function getFilter(id: string): FilterPreset {
  return FILTERS.find((f) => f.id === id) ?? FILTERS[0]!;
}

/* ------------------------------------------------------------ transitions */

export interface TransitionInfo {
  type: TransitionType;
  name: string;
  description: string;
  defaultDuration: number;
}

export const TRANSITIONS: TransitionInfo[] = [
  { type: 'cut', name: 'Cut', description: 'Instant switch, no effect.', defaultDuration: 0 },
  { type: 'fade', name: 'Fade', description: 'Previous clip fades to the background, then this clip fades in.', defaultDuration: 0.6 },
  { type: 'dissolve', name: 'Dissolve', description: 'Cross-fades from the previous clip to this one.', defaultDuration: 0.6 },
  { type: 'slide-left', name: 'Slide', description: 'This clip slides in from the right, pushing the previous one out.', defaultDuration: 0.5 },
  { type: 'slide-right', name: 'Slide back', description: 'This clip slides in from the left.', defaultDuration: 0.5 },
  { type: 'slide-up', name: 'Slide up', description: 'This clip rises in from the bottom.', defaultDuration: 0.5 },
  { type: 'wipe', name: 'Wipe', description: 'This clip is revealed by a sweeping edge.', defaultDuration: 0.5 },
  { type: 'zoom', name: 'Zoom', description: 'This clip zooms in while fading over the previous one.', defaultDuration: 0.6 },
];

export function getTransition(type: TransitionType): TransitionInfo {
  return TRANSITIONS.find((t) => t.type === type) ?? TRANSITIONS[0]!;
}

/* -------------------------------------------------------- text animations */

export const ANIMATIONS: { type: AnimationType; name: string; textOnly?: boolean }[] = [
  { type: 'none', name: 'None' },
  { type: 'fade', name: 'Fade' },
  { type: 'slide-up', name: 'Slide up' },
  { type: 'slide-down', name: 'Slide down' },
  { type: 'slide-left', name: 'Slide left' },
  { type: 'slide-right', name: 'Slide right' },
  { type: 'pop', name: 'Pop' },
  { type: 'typewriter', name: 'Typewriter', textOnly: true },
];

export const MOTIONS: { type: MotionType; name: string }[] = [
  { type: 'none', name: 'None' },
  { type: 'zoom-in', name: 'Slow zoom in' },
  { type: 'zoom-out', name: 'Slow zoom out' },
  { type: 'pan-left', name: 'Pan left' },
  { type: 'pan-right', name: 'Pan right' },
];
