/**
 * Template definitions. A template is DATA: slots (replaceable media), text
 * placeholders and stickers with exact timings. `buildTemplateProject` turns
 * one into a normal, fully editable project - nothing is flattened.
 */
import type {
  Adjustments,
  AnimationType,
  AspectId,
  Asset,
  BorderSpec,
  Clip,
  FitMode,
  FrameRate,
  MotionType,
  PlaceholderStyle,
  Project,
  TextAlign,
  TextStyle,
  Track,
  Transform,
  TransitionType,
} from './types.ts';
import { addTrack, fillSlots } from './timeline.ts';
import { createBlankProject, createStickerClip, createTextClip, createVisualClip } from './project.ts';
import { round3, uid } from './util.ts';

export type TemplateCategory = 'Social' | 'Travel' | 'Product' | 'Events' | 'Food' | 'Photo Stories';
export const TEMPLATE_CATEGORIES: TemplateCategory[] = ['Social', 'Travel', 'Product', 'Events', 'Food', 'Photo Stories'];

export interface SlotDef {
  label: string;
  duration: number;
  accepts?: 'image' | 'video' | 'any';
  transition?: TransitionType;
  transitionDuration?: number;
  motion?: MotionType;
  fit?: FitMode;
  style?: PlaceholderStyle;
  /** 0 = main track. 1+ = extra video layers stacked above it. */
  layer?: number;
  /** Absolute start time; only used for layers above the main track. */
  start?: number;
  transform?: Partial<Transform>;
  radius?: number;
  border?: BorderSpec;
  opacity?: number;
  filter?: string;
  adjust?: Partial<Adjustments>;
}

export interface TextDef {
  text: string;
  at: number;
  duration: number;
  preset: string;
  x?: number;
  y?: number;
  size?: number;
  color?: string;
  in?: AnimationType;
  out?: AnimationType;
  inDur?: number;
  outDur?: number;
  align?: TextAlign;
  maxWidth?: number;
  rotation?: number;
  opacity?: number;
  style?: Partial<TextStyle>;
}

export interface StickerDef {
  id: string;
  at: number;
  duration: number;
  x: number;
  y: number;
  scale?: number;
  color?: string;
  rotation?: number;
  in?: AnimationType;
  out?: AnimationType;
}

export interface TemplateDef {
  id: string;
  name: string;
  category: TemplateCategory;
  blurb: string;
  aspect: AspectId;
  fps?: FrameRate;
  background: string;
  palette: [string, string, string];
  styles: PlaceholderStyle[];
  filter?: string;
  slots: SlotDef[];
  texts: TextDef[];
  stickers?: StickerDef[];
  tags: string[];
}

/* ---------------------------------------------------------- small helpers */

const seq = (labels: string[], duration: number, extra: Partial<SlotDef> = {}): SlotDef[] =>
  labels.map((label) => ({ label, duration, ...extra }));

const names = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`);
const alt = <T,>(a: T, b: T) => (i: number) => (i % 2 === 0 ? a : b);

function withAlt(slots: SlotDef[], fn: (i: number) => Partial<SlotDef>): SlotDef[] {
  return slots.map((s, i) => ({ ...s, ...fn(i) }));
}

const T = (text: string, at: number, duration: number, preset: string, extra: Partial<TextDef> = {}): TextDef => ({ text, at, duration, preset, ...extra });
const S = (id: string, at: number, duration: number, x: number, y: number, extra: Partial<StickerDef> = {}): StickerDef => ({ id, at, duration, x, y, ...extra });

/* -------------------------------------------------------------- templates */

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'travel-postcard', name: 'Travel Postcard', category: 'Travel', aspect: '4:5',
    blurb: 'Tilted photo cards with a handwritten greeting.', tags: ['photos', 'greeting', 'holiday'],
    background: '#173a52', palette: ['#ff9966', '#ff5e62', '#2b5876'], styles: ['sunset', 'dunes', 'aurora', 'sunset'], filter: 'warm',
    slots: withAlt(seq(names('Postcard', 4), 3, { transition: 'dissolve', transitionDuration: 0.7, fit: 'fill', radius: 2, border: { width: 22, color: '#fff7ea' } }), (i) => ({
      motion: alt<MotionType>('zoom-in', 'zoom-out')(i),
      transform: { scale: 0.7, y: 0, rotation: [-2, 1.5, -1, 2][i] },
    })),
    texts: [
      T('Greetings from', 0.3, 3.3, 'script', { y: -0.415, size: 108, color: '#fff3df' }),
      T('YOUR DESTINATION', 0.7, 3, 'impact', { y: 0.425, size: 66, color: '#ffffff', style: { strokeWidth: 0, letterSpacing: 8 }, in: 'slide-up' }),
      T('Golden hour, day two', 4, 3.5, 'label', { y: 0.425, size: 40 }),
      T('Wish you were here', 9, 3, 'elegant', { y: 0.425, size: 76, color: '#fff3df' }),
    ],
    stickers: [S('sun', 6.4, 2.4, 0.33, -0.4, { scale: 0.8 }), S('sparkle', 0.8, 2.6, -0.34, -0.3, { scale: 0.6, color: '#fff3df' })],
  },
  {
    id: 'daily-recap', name: 'Daily Recap', category: 'Social', aspect: '9:16',
    blurb: 'Five quick moments with captions, from morning to night.', tags: ['vlog', 'story', 'day'],
    background: '#12141c', palette: ['#7f7fd5', '#86a8e7', '#91eae4'], styles: ['aurora', 'grid', 'rings', 'stripes', 'aurora'], filter: 'vivid',
    slots: seq(['Morning', 'Lunch', 'Afternoon', 'Evening', 'Night'], 2.6, { transition: 'slide-left', transitionDuration: 0.45, fit: 'fill' }),
    texts: [
      T('DAILY RECAP', 0.2, 2.4, 'label', { y: -0.4, size: 50 }),
      ...['Morning', 'Lunch', 'Afternoon', 'Evening', 'Night'].map((c, i) => T(c, i * 2.6 + 0.3, 2.1, 'clean', { y: 0.34, size: 92, in: 'slide-up' })),
    ],
    stickers: [S('sparkle', 0.5, 2, 0.3, -0.3, { scale: 0.8, color: '#ffffff' }), S('star', 7.9, 2, -0.3, -0.3, { scale: 0.7 })],
  },
  {
    id: 'product-reveal', name: 'Product Reveal', category: 'Product', aspect: '1:1',
    blurb: 'Hero shot, close-up and call to action with a price badge.', tags: ['shop', 'launch', 'ad'],
    background: '#0c0f14', palette: ['#2b3138', '#4de3c1', '#161a1f'], styles: ['grid', 'rings', 'aurora'],
    slots: [
      { label: 'Hero shot', duration: 4, fit: 'fill', motion: 'zoom-out' },
      { label: 'Detail', duration: 3, fit: 'fill', motion: 'zoom-in', transition: 'wipe', transitionDuration: 0.5 },
      { label: 'In use', duration: 3, fit: 'fill', motion: 'zoom-in', transition: 'dissolve', transitionDuration: 0.6 },
    ],
    texts: [
      T('NEW', 0.4, 3, 'label', { y: -0.4, size: 44 }),
      T('Your Product', 0.8, 3.2, 'impact', { y: 0.25, size: 108, style: { strokeWidth: 0 } }),
      T('Designed to be noticed', 1.4, 2.6, 'clean', { y: 0.405, size: 42, style: { weight: 500 } }),
      T('$00', 0.9, 3, 'clean', { x: 0.32, y: -0.3, size: 72, color: '#0d1114', style: { shadowBlur: 0, weight: 900 } }),
      T('Close-up', 4.4, 2.4, 'label', { y: 0.38, size: 46 }),
      T('Shop now', 7.4, 2.6, 'label', { y: 0.34, size: 76 }),
    ],
    stickers: [S('burst', 0.7, 3.3, 0.32, -0.3, { scale: 1.15, color: '#4de3c1', rotation: 8 })],
  },
  {
    id: 'photo-beat', name: 'Photo Beat', category: 'Social', aspect: '9:16',
    blurb: 'Ten one-second photos that snap along to your music.', tags: ['beat', 'fast', 'music'],
    background: '#0e0e12', palette: ['#ff0844', '#ffb199', '#7f00ff'], styles: ['stripes', 'rings', 'aurora', 'grid', 'sunset', 'dunes'], filter: 'vivid',
    slots: withAlt(seq(names('Beat', 10), 1, { fit: 'fill', motion: 'zoom-in' }), (i) => ({ transition: (i % 2 ? 'zoom' : 'cut') as TransitionType, transitionDuration: 0.2 })),
    texts: [
      T('ON BEAT', 0, 1.7, 'impact', { size: 210, color: '#ffffff', style: { strokeWidth: 0 }, in: 'pop' }),
      T('DROP', 5, 1.5, 'impact', { size: 260, color: '#ffd84d', style: { strokeWidth: 0 }, in: 'pop', y: -0.1 }),
      T('Add your music in Audio', 7.4, 2.5, 'subtitle', { size: 46 }),
    ],
    stickers: [S('star', 2, 0.5, -0.3, -0.3), S('bolt', 4, 0.5, 0.3, 0.3), S('burst', 6, 0.6, -0.25, 0.25, { scale: 1.2 }), S('sparkle', 8, 0.6, 0.28, -0.3)],
  },
  {
    id: 'film-diary', name: 'Film Diary', category: 'Photo Stories', aspect: '3:4',
    blurb: 'Faded film prints with typewriter captions.', tags: ['vintage', 'retro', 'journal'],
    background: '#14110f', palette: ['#3a2f2a', '#c9a26b', '#6b8f8a'], styles: ['dunes', 'grid', 'rings', 'aurora', 'stripes'], filter: 'vintage',
    slots: seq(names('Frame', 5), 3, { transition: 'fade', transitionDuration: 0.8, fit: 'fill', motion: 'zoom-in', radius: 1, border: { width: 16, color: '#f4ecdf' }, transform: { scale: 0.82, y: -0.04 } }),
    texts: [
      T('FILM DIARY', 0.3, 2.7, 'typewriter', { y: 0.34, size: 58, color: '#f4ecdf' }),
      T('Vol. 01 - Summer', 3.2, 2.8, 'typewriter', { y: 0.34, size: 48, color: '#f4ecdf' }),
      ...[1, 2, 3, 4, 5].map((n) => T(`No. 0${n}`, (n - 1) * 3 + 0.4, 2.4, 'typewriter', { y: 0.42, size: 40, color: '#c9a26b', style: { boxOpacity: 0 }, in: 'fade', inDur: 0.4 })),
    ],
    stickers: [S('brackets', 0, 15, 0, -0.04, { scale: 2.9, color: '#f4ecdf', in: 'fade' })],
  },
  {
    id: 'wedding-moments', name: 'Wedding Moments', category: 'Events', aspect: '16:9',
    blurb: 'Soft dissolves, script names and a closing vow.', tags: ['wedding', 'romantic', 'slow'],
    background: '#1a1416', palette: ['#f6d5c8', '#d8a7a0', '#8c6a6a'], styles: ['aurora', 'dunes', 'sunset', 'rings', 'aurora', 'dunes'], filter: 'dream',
    slots: seq(names('Moment', 6), 3, { transition: 'dissolve', transitionDuration: 0.9, fit: 'fill', motion: 'zoom-in' }),
    texts: [
      T('Anna & Ben', 0.5, 3.6, 'script', { y: -0.05, size: 170, color: '#fff4ec', inDur: 1 }),
      T('JUNE 12 . 2027', 1.2, 2.9, 'elegant', { y: 0.14, size: 50, style: { italic: false, letterSpacing: 12 } }),
      T('Our story', 6, 2.6, 'elegant', { y: 0.34, size: 84 }),
      T('Forever begins today', 14, 4, 'elegant', { y: 0, size: 100, inDur: 1.2 }),
    ],
    stickers: [S('heart', 14.6, 3.4, 0, -0.22, { scale: 0.8, color: '#ffb4a2' })],
  },
  {
    id: 'fit-check', name: 'Fit Check', category: 'Social', aspect: '9:16',
    blurb: 'Outfit reveal with labels and a 10/10 stamp.', tags: ['fashion', 'ootd', 'style'],
    background: '#0b0b0f', palette: ['#00c6ff', '#0072ff', '#ff00cc'], styles: ['stripes', 'grid', 'aurora'], filter: 'vivid',
    slots: [
      { label: 'Full fit', duration: 3.2, fit: 'fill', motion: 'zoom-in' },
      { label: 'Top', duration: 2.8, fit: 'fill', transition: 'slide-up', transitionDuration: 0.35 },
      { label: 'Kicks', duration: 3, fit: 'fill', transition: 'wipe', transitionDuration: 0.35, motion: 'zoom-in' },
    ],
    texts: [
      T('FIT CHECK', 0.2, 2.8, 'impact', { y: -0.38, size: 160, style: { strokeWidth: 0 } }),
      T('Jacket - Brand', 3.5, 2.3, 'label', { y: 0.36, size: 50 }),
      T('Kicks - Brand', 6.4, 2.4, 'label', { y: 0.36, size: 50 }),
      T('10/10', 7, 2, 'pop', { y: -0.12, size: 210, rotation: -8 }),
    ],
    stickers: [S('arrow', 3.6, 2, 0.24, 0.12, { scale: 0.9, rotation: 200 }), S('star', 7.2, 1.8, 0.3, -0.28, { scale: 0.8 })],
  },
  {
    id: 'recipe-reel', name: 'Recipe Reel', category: 'Food', aspect: '9:16',
    blurb: 'Ingredients, prep, cook and plate in five steps.', tags: ['cooking', 'steps', 'kitchen'],
    background: '#1b130d', palette: ['#f2994a', '#f2c94c', '#eb5757'], styles: ['sunset', 'dunes', 'aurora', 'rings', 'sunset'], filter: 'warm',
    slots: [
      { label: 'Ingredients', duration: 3, fit: 'fill' },
      { label: 'Prep', duration: 3.5, fit: 'fill', transition: 'dissolve', transitionDuration: 0.5 },
      { label: 'Cook', duration: 3.5, fit: 'fill', transition: 'dissolve', transitionDuration: 0.5 },
      { label: 'Plate', duration: 3.5, fit: 'fill', transition: 'dissolve', transitionDuration: 0.5, motion: 'zoom-in' },
      { label: 'Serve', duration: 3.5, fit: 'fill', transition: 'dissolve', transitionDuration: 0.5, motion: 'zoom-out' },
    ],
    texts: [
      T('Recipe name', 0.3, 2.7, 'clean', { y: -0.36, size: 104 }),
      T('STEP 1 - Gather', 3.3, 2.9, 'label', { y: 0.36, size: 48 }),
      T('STEP 2 - Prep', 6.8, 3, 'label', { y: 0.36, size: 48 }),
      T('STEP 3 - Cook', 10.3, 3, 'label', { y: 0.36, size: 48 }),
      T('Enjoy!', 13.9, 3.4, 'script', { y: 0.3, size: 160, color: '#ffe8b0' }),
    ],
    stickers: [S('sparkle', 14, 3, 0.3, -0.3, { scale: 0.9, color: '#ffe8b0' })],
  },
  {
    id: 'event-countdown', name: 'Event Countdown', category: 'Events', aspect: '9:16',
    blurb: 'A 5-4-3-2-1 countdown that explodes into your invite.', tags: ['party', 'countdown', 'invite'],
    background: '#120a24', palette: ['#7b2ff7', '#f107a3', '#00d2ff'], styles: ['aurora', 'grid'],
    slots: [
      { label: 'Backdrop', duration: 5.5, fit: 'fill', motion: 'zoom-in', adjust: { brightness: -15 } },
      { label: 'Highlight', duration: 5.5, fit: 'fill', transition: 'wipe', transitionDuration: 0.6, motion: 'zoom-out' },
    ],
    texts: [
      ...[5, 4, 3, 2, 1].map((n, i) => T(String(n), i, 0.95, 'impact', { size: 520, style: { strokeWidth: 0 }, in: 'pop', inDur: 0.35, out: 'fade', outDur: 0.2 })),
      T('THE BIG NIGHT', 5.2, 3, 'impact', { y: -0.12, size: 150, style: { strokeWidth: 0 } }),
      T('Sat - 8 PM - Venue name', 5.9, 4.6, 'label', { y: 0.08, size: 48 }),
      T('See you there', 8.2, 2.8, 'script', { y: 0.34, size: 130, color: '#ffe0f4' }),
    ],
    stickers: [S('confetti', 5.2, 5.8, 0, 0, { scale: 3.4, in: 'fade' }), S('sparkle', 5.4, 2, 0.3, -0.3, { scale: 0.9, color: '#ffffff' })],
  },
  {
    id: 'before-after', name: 'Before & After', category: 'Product', aspect: '4:5',
    blurb: 'A wipe reveal that shows off the transformation.', tags: ['transformation', 'compare', 'reveal'],
    background: '#0d1218', palette: ['#bdc3c7', '#2c3e50', '#4de3c1'], styles: ['grid', 'aurora'],
    slots: [
      { label: 'Before', duration: 4, fit: 'fill', filter: 'fade' },
      { label: 'After', duration: 4, fit: 'fill', filter: 'vivid', transition: 'wipe', transitionDuration: 0.8, motion: 'zoom-in' },
    ],
    texts: [
      T('BEFORE', 0.2, 3.6, 'label', { y: -0.4, size: 58, color: '#0d1114' }),
      T('AFTER', 4.2, 3.6, 'label', { y: -0.4, size: 58 }),
      T('Same place. New look.', 5, 3, 'elegant', { y: 0.38, size: 74 }),
    ],
    stickers: [S('arrow', 3.1, 1.6, 0.33, 0.05, { scale: 0.9 }), S('sparkle', 4.8, 2.4, 0.3, 0.2, { scale: 0.9, color: '#ffffff' })],
  },
  {
    id: 'quote-in-motion', name: 'Quote in Motion', category: 'Social', aspect: '1:1',
    blurb: 'A calm background with words that appear line by line.', tags: ['quote', 'text', 'minimal'],
    background: '#10131a', palette: ['#243b55', '#141e30', '#4de3c1'], styles: ['aurora'],
    slots: [{ label: 'Background', duration: 10, fit: 'fill', motion: 'zoom-in', filter: 'dramatic', adjust: { brightness: -30 } }],
    texts: [
      T('“', 0.2, 9.6, 'elegant', { y: -0.3, size: 340, color: '#4de3c1', style: { italic: false, shadowBlur: 0 } }),
      T('Make it simple,', 0.8, 9, 'elegant', { y: -0.06, size: 100, inDur: 1 }),
      T('but significant.', 2.4, 7.4, 'elegant', { y: 0.08, size: 100, inDur: 1 }),
      T('YOUR NAME', 4.4, 5.4, 'clean', { y: 0.34, size: 40, color: '#4de3c1', style: { letterSpacing: 10, weight: 700 } }),
    ],
    stickers: [S('squiggle', 4.8, 5, 0, 0.2, { scale: 1.5, color: '#4de3c1', in: 'fade' })],
  },
  {
    id: 'cinematic-collage', name: 'Cinematic Collage', category: 'Photo Stories', aspect: '16:9',
    blurb: 'A hero shot with three floating frames on extra layers.', tags: ['collage', 'layers', 'cinema'],
    background: '#0a0c10', palette: ['#232526', '#6a85b6', '#bac8e0'], styles: ['dunes', 'aurora', 'rings', 'sunset'], filter: 'dramatic',
    slots: [
      { label: 'Hero', duration: 12, fit: 'fill', motion: 'zoom-in', adjust: { brightness: -12 } },
      { label: 'Frame A', duration: 9, layer: 1, start: 1, fit: 'fill', radius: 3, border: { width: 6, color: '#ffffff' }, transform: { scale: 0.3, x: -0.3, y: 0.22, rotation: -3 }, transition: 'zoom', transitionDuration: 0.5 },
      { label: 'Frame B', duration: 8, layer: 2, start: 2.5, fit: 'fill', radius: 3, border: { width: 6, color: '#ffffff' }, transform: { scale: 0.3, x: 0.3, y: -0.2, rotation: 2.5 }, transition: 'zoom', transitionDuration: 0.5 },
      { label: 'Frame C', duration: 7, layer: 3, start: 4, fit: 'fill', radius: 3, border: { width: 6, color: '#ffffff' }, transform: { scale: 0.3, x: 0.28, y: 0.26, rotation: 1 }, transition: 'zoom', transitionDuration: 0.5 },
    ],
    texts: [
      T('A MOMENT IN FRAMES', 0.5, 4, 'clean', { y: -0.38, size: 64, style: { letterSpacing: 14, weight: 300 } }),
      T('Add your clips', 6, 5, 'elegant', { y: 0.38, size: 70 }),
    ],
  },
  {
    id: 'trip-highlights', name: 'Trip Highlights', category: 'Travel', aspect: '16:9',
    blurb: 'Day-by-day slides with lower-third place names.', tags: ['trip', 'journey', 'places'],
    background: '#0b1620', palette: ['#00c9ff', '#92fe9d', '#1e3c72'], styles: ['aurora', 'dunes', 'sunset', 'rings', 'aurora'], filter: 'vivid',
    slots: seq(names('Day', 5), 3, { transition: 'slide-left', transitionDuration: 0.5, fit: 'fill', motion: 'zoom-in' }),
    texts: [
      T('TRIP HIGHLIGHTS', 0.4, 2.6, 'impact', { y: -0.04, size: 140, style: { strokeWidth: 0, letterSpacing: 6 } }),
      ...[1, 2, 3, 4, 5].map((n) => T(`Day ${n} - Place name`, (n - 1) * 3 + 0.5, 2.4, 'label', { x: -0.22, y: 0.38, size: 44, align: 'left', maxWidth: 0.5 })),
    ],
    stickers: [S('pin', 3.2, 2.6, 0.38, -0.32, { scale: 0.7 }), S('arrow-curve', 9.4, 2.4, 0.3, 0.1, { scale: 1.1 })],
  },
  {
    id: 'menu-special', name: 'Menu Special', category: 'Food', aspect: '1:1',
    blurb: "Today's dishes with a price burst and chef's note.", tags: ['restaurant', 'menu', 'dish'],
    background: '#1d1410', palette: ['#c0392b', '#f39c12', '#27ae60'], styles: ['sunset', 'aurora', 'dunes'], filter: 'warm',
    slots: [
      { label: 'Dish 1', duration: 3.5, fit: 'fill', motion: 'zoom-in' },
      { label: 'Dish 2', duration: 3.5, fit: 'fill', motion: 'zoom-out', transition: 'dissolve', transitionDuration: 0.5 },
      { label: 'Chef', duration: 3, fit: 'fill', transition: 'dissolve', transitionDuration: 0.5 },
    ],
    texts: [
      T("Chef's Special", 0.3, 3.2, 'elegant', { y: -0.36, size: 112, style: { weight: 700 } }),
      T('$12', 0.9, 2.6, 'clean', { x: 0.33, y: 0.3, size: 80, color: '#fff', style: { weight: 900, shadowBlur: 0 }, rotation: -8 }),
      T('Signature dish', 3.9, 3, 'label', { y: 0.36, size: 48 }),
      T('Made fresh daily', 7.2, 2.8, 'script', { y: 0.3, size: 120, color: '#ffe8b0' }),
    ],
    stickers: [S('burst', 0.8, 2.8, 0.33, 0.3, { scale: 1.25, color: '#eb5757', rotation: 6 })],
  },
  {
    id: 'memory-lane', name: 'Memory Lane', category: 'Photo Stories', aspect: '4:5',
    blurb: 'Polaroid-style prints that drift in on a cream table.', tags: ['polaroid', 'family', 'scrapbook'],
    background: '#e8dcc8', palette: ['#d4a373', '#a3b18a', '#588157'], styles: ['dunes', 'aurora', 'sunset', 'rings', 'dunes'],
    slots: withAlt(seq(names('Memory', 5), 3, { transition: 'fade', transitionDuration: 0.6, fit: 'fill', border: { width: 26, color: '#ffffff' } }), (i) => ({
      transform: { scale: 0.68, y: -0.02, rotation: [-3, 2.5, -2, 3, -1.5][i] },
      motion: 'none' as MotionType,
    })),
    texts: [
      T('Memory Lane', 0.3, 2.7, 'script', { y: -0.415, size: 108, color: '#4a3b2a', style: { shadowBlur: 0 } }),
      ...['Summer days', 'Sunday best', 'Laughing out loud', 'Just us', 'Home again'].map((c, i) => T(c, i * 3 + 0.5, 2.3, 'script', { y: 0.415, size: 92, color: '#4a3b2a', style: { shadowBlur: 0 } })),
    ],
    stickers: [S('heart', 12.4, 2.4, 0.33, -0.36, { scale: 0.55, color: '#d6736b' })],
  },
];

export function getTemplate(id: string): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

/** Length of a template = end of its last clip across all layers. */
export function templateDuration(def: TemplateDef): number {
  let main = 0;
  let end = 0;
  for (const s of def.slots) {
    if ((s.layer ?? 0) === 0) {
      main += s.duration;
      end = Math.max(end, main);
    } else end = Math.max(end, (s.start ?? 0) + s.duration);
  }
  for (const t of def.texts) end = Math.max(end, t.at + t.duration);
  return round3(end);
}

export function templateSlotCount(def: TemplateDef): number {
  return def.slots.length;
}

/* ---------------------------------------------------------------- builder */

function placeholderAsset(def: TemplateDef, slot: SlotDef, index: number): Asset {
  const portrait = def.aspect === '9:16' || def.aspect === '3:4' || def.aspect === '4:5';
  const [c0, c1, c2] = def.palette;
  const rot: [string, string, string][] = [[c0, c1, c2], [c1, c2, c0], [c2, c0, c1]];
  return {
    id: uid('ph'),
    kind: 'image',
    name: slot.label,
    mime: 'image/x-generated',
    size: 0,
    duration: 0,
    width: portrait ? 810 : 1280,
    height: portrait ? 1280 : 720,
    hasAudio: false,
    placeholder: {
      style: slot.style ?? def.styles[index % def.styles.length]!,
      colors: rot[index % 3]!,
      seed: 1000 + index * 37 + def.id.length * 11,
    },
  };
}

/**
 * Creates a normal project from a template: real tracks, real clips, real
 * text. Slots start as generated placeholders; pass `assets` to fill them.
 */
export function buildTemplateProject(def: TemplateDef, opts: { name?: string; assets?: Asset[] } = {}): Project {
  let project = createBlankProject({ name: opts.name ?? def.name, aspect: def.aspect, fps: def.fps ?? 30, background: def.background });
  project = { ...project, templateId: def.id };
  const maxLayer = def.slots.reduce((m, s) => Math.max(m, s.layer ?? 0), 0);
  const mainTrack = project.tracks.find((t) => t.kind === 'video')!;
  const overlayTrack = project.tracks.find((t) => t.kind === 'overlay')!;

  // Track order, top to bottom: text/stickers, layer N ... layer 1, main video, audio.
  // addTrack puts each new video layer above the existing ones.
  const layerTracks = new Map<number, Track>();
  for (let l = 1; l <= maxLayer; l++) {
    const res = addTrack(project, 'video', `Layer ${l + 1}`);
    project = res.project;
    layerTracks.set(l, res.track);
  }

  const assets: Asset[] = [];
  const clipsByTrack = new Map<string, Clip[]>();
  let cursor = 0;
  def.slots.forEach((slot, i) => {
    const asset = placeholderAsset(def, slot, i);
    assets.push(asset);
    const layer = slot.layer ?? 0;
    const start = layer === 0 ? cursor : (slot.start ?? 0);
    if (layer === 0) cursor += slot.duration;
    const clip = createVisualClip(asset, start, { duration: slot.duration });
    clip.fit = slot.fit ?? 'fill';
    clip.motion = slot.motion ?? 'none';
    clip.filter = slot.filter ?? def.filter ?? 'none';
    clip.radius = slot.radius ?? 0;
    clip.opacity = slot.opacity ?? 1;
    if (slot.border) clip.border = { ...slot.border };
    if (slot.transform) clip.transform = { ...clip.transform, ...slot.transform };
    if (slot.adjust) clip.adjust = { ...clip.adjust, ...slot.adjust };
    if (slot.transition) clip.transitionIn = { type: slot.transition, duration: slot.transitionDuration ?? 0.5 };
    if (i === 0 && layer === 0) clip.transitionIn = { type: 'cut', duration: 0.5 };
    clip.slot = { id: uid('slot'), label: slot.label, accepts: slot.accepts ?? 'any', filled: false };
    const track = layer === 0 ? mainTrack : layerTracks.get(layer)!;
    clipsByTrack.set(track.id, [...(clipsByTrack.get(track.id) ?? []), clip]);
  });

  const textClips = def.texts.map((t) => {
    const clip = createTextClip(t.at, { preset: t.preset, text: t.text, duration: t.duration });
    clip.transform = { ...clip.transform, x: t.x ?? 0, y: t.y ?? clip.transform.y, rotation: t.rotation ?? 0 };
    if (t.size) clip.style.size = t.size;
    if (t.color) clip.style.color = t.color;
    if (t.align) clip.style.align = t.align;
    if (t.maxWidth) clip.style.maxWidth = t.maxWidth;
    if (t.opacity !== undefined) clip.opacity = t.opacity;
    if (t.style) clip.style = { ...clip.style, ...t.style };
    if (t.in) clip.animIn = { type: t.in, duration: t.inDur ?? clip.animIn.duration };
    else if (t.inDur) clip.animIn = { ...clip.animIn, duration: t.inDur };
    if (t.out) clip.animOut = { type: t.out, duration: t.outDur ?? clip.animOut.duration };
    else if (t.outDur) clip.animOut = { ...clip.animOut, duration: t.outDur };
    return clip;
  });
  const stickerClips = (def.stickers ?? []).map((s) => {
    const clip = createStickerClip(s.id, s.at, { duration: s.duration, color: s.color });
    clip.transform = { x: s.x, y: s.y, scale: s.scale ?? 1, rotation: s.rotation ?? 0 };
    if (s.in) clip.animIn = { type: s.in, duration: 0.4 };
    if (s.out) clip.animOut = { type: s.out, duration: 0.3 };
    return clip;
  });

  // Overlay clips can overlap in time (a title over a sticker), and one track cannot hold
  // overlapping clips, so spread them over as many lanes as needed. Stickers get their own lanes
  // underneath the text lanes, so a burst or confetti never covers the words that sit on it.
  const packLanes = (clips: Clip[]): Clip[][] => {
    const lanes: Clip[][] = [];
    for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
      const lane = lanes.find((l) => l.every((c) => clip.start >= c.start + c.duration - 1e-6 || clip.start + clip.duration <= c.start + 1e-6));
      if (lane) lane.push(clip);
      else lanes.push([clip]);
    }
    return lanes;
  };
  const lanes = [...packLanes(stickerClips), ...packLanes(textClips)]; // bottom to top
  const overlayIds: string[] = [overlayTrack.id];
  while (overlayIds.length < lanes.length) {
    const res = addTrack(project, 'overlay');
    project = res.project;
    overlayIds.push(res.track.id);
  }
  lanes.forEach((lane, i) => clipsByTrack.set(overlayIds[i]!, lane));

  project = {
    ...project,
    assets,
    tracks: project.tracks.map((t) => (clipsByTrack.has(t.id) ? { ...t, clips: [...clipsByTrack.get(t.id)!].sort((a, b) => a.start - b.start) } : t)),
  };
  if (opts.assets?.length) {
    project = { ...project, assets: [...project.assets, ...opts.assets] };
    project = fillSlots(project, opts.assets).project;
    // Generated stand-ins that no clip uses any more would only clutter the media library.
    const used = new Set(project.tracks.flatMap((t) => t.clips).flatMap((c) => ('assetId' in c ? [c.assetId] : [])));
    project = { ...project, assets: project.assets.filter((a) => !a.placeholder || used.has(a.id)) };
  }
  return project;
}
