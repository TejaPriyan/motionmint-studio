import type { AspectId, FrameRate } from './types.ts';

export interface AspectInfo {
  id: AspectId;
  w: number;
  h: number;
  label: string;
  hint: string;
}

export const ASPECTS: AspectInfo[] = [
  { id: '9:16', w: 9, h: 16, label: '9:16', hint: 'Reels, Shorts, Stories' },
  { id: '16:9', w: 16, h: 9, label: '16:9', hint: 'YouTube, widescreen' },
  { id: '1:1', w: 1, h: 1, label: '1:1', hint: 'Square feed posts' },
  { id: '4:5', w: 4, h: 5, label: '4:5', hint: 'Portrait feed posts' },
  { id: '3:4', w: 3, h: 4, label: '3:4', hint: 'Classic portrait' },
];

export const RESOLUTIONS = [480, 720, 1080, 1440, 2160] as const;
export const FRAME_RATES: FrameRate[] = [24, 25, 30, 60];

/** Shortest clip the editor will create or allow trimming down to (seconds). */
export const MIN_CLIP = 0.1;
/** Tolerance for floating point comparisons on the timeline (seconds). */
export const EPS = 1e-4;
export const DEFAULT_IMAGE_DURATION = 3;
export const DEFAULT_TEXT_DURATION = 3;
export const DEFAULT_STICKER_DURATION = 3;
export const HISTORY_LIMIT = 100;
export const MAX_FILE_BYTES = 2 * 1024 ** 3;
export const WARN_FILE_BYTES = 300 * 1024 ** 2;
export const MAX_PROJECT_SECONDS = 60 * 60;

export function getAspect(id: AspectId): AspectInfo {
  return ASPECTS.find((a) => a.id === id) ?? ASPECTS[0]!;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Output pixel size for an aspect ratio and short-side resolution (always even). */
export function outputSize(aspect: AspectId, shortSide: number): { width: number; height: number } {
  const a = getAspect(aspect);
  if (a.w === a.h) return { width: even(shortSide), height: even(shortSide) };
  if (a.w < a.h) return { width: even(shortSide), height: even((shortSide * a.h) / a.w) };
  return { width: even((shortSide * a.w) / a.h), height: even(shortSide) };
}

export function resolutionLabel(shortSide: number): string {
  if (shortSide === 2160) return '4K';
  if (shortSide === 1440) return '2K';
  return `${shortSide}p`;
}
