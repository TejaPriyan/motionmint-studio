/**
 * Renders a still of a project with the same compositor the preview and the
 * exporter use. Used for the home screen's recent projects (using the small
 * thumbnails stored on each asset, so no media files need to be decoded) and
 * for the template gallery (whose visuals are generated, so what you see on the
 * card is literally a frame of the template).
 */
import { outputSize } from '../core/constants.ts';
import { getAsset, getProjectDuration } from '../core/project.ts';
import type { Project, VisualClip } from '../core/types.ts';
import { isTextClip } from '../core/types.ts';
import { clamp } from '../core/util.ts';
import { getPlaceholderCanvas } from '../media/placeholders.ts';
import { renderFrame, type SourceFrame } from './compositor.ts';

const MAX_CACHED = 96;
const decoded = new Map<string, Promise<SourceFrame | null>>();

function decodeThumbnail(assetId: string, dataUrl: string, w: number, h: number): Promise<SourceFrame | null> {
  const key = `${assetId}|${dataUrl.length}|${dataUrl.slice(-32)}`;
  const hit = decoded.get(key);
  if (hit) return hit;
  const job = new Promise<SourceFrame | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ drawable: img, width: img.naturalWidth || w, height: img.naturalHeight || h });
    img.onerror = () => {
      decoded.delete(key);
      resolve(null);
    };
    img.src = dataUrl;
  });
  decoded.set(key, job);
  if (decoded.size > MAX_CACHED) {
    const oldest = decoded.keys().next().value;
    if (oldest !== undefined) decoded.delete(oldest);
  }
  return job;
}

async function sourceFor(project: Project, clip: VisualClip): Promise<SourceFrame | null> {
  const asset = getAsset(project, clip.assetId);
  if (!asset) return null;
  if (asset.placeholder) {
    const c = getPlaceholderCanvas(asset.placeholder, asset.width || 1280, asset.height || 720);
    return { drawable: c, width: c.width, height: c.height };
  }
  if (!asset.thumbnail) return null;
  return decodeThumbnail(asset.id, asset.thumbnail, asset.width, asset.height);
}

/** A moment where the project looks like itself: after the first title has animated in. */
export function representativeTime(project: Project): number {
  const duration = getProjectDuration(project);
  if (duration <= 0) return 0;
  let t = 0.4;
  const texts = project.tracks.flatMap((tr) => tr.clips).filter(isTextClip);
  if (texts.length) {
    const first = texts.reduce((a, b) => (b.start < a.start ? b : a));
    t = first.start + first.animIn.duration + 0.15;
  }
  return clamp(Math.min(t, duration * 0.4), 0, Math.max(0, duration - 0.05));
}

export interface ThumbnailOptions {
  /** Short side of the image in px. */
  size?: number;
  /** Project time to render; defaults to `representativeTime`. */
  time?: number;
  quality?: number;
}

/** Returns a JPEG data URL of the project at one moment. */
export async function renderProjectThumbnail(project: Project, opts: ThumbnailOptions = {}): Promise<string> {
  const { width, height } = outputSize(project.settings.aspect, opts.size ?? 270);
  const t = opts.time ?? representativeTime(project);

  const frames = new Map<string, SourceFrame | null>();
  const needed = project.tracks.flatMap((track) => (track.kind === 'audio' ? [] : track.clips)).filter((c): c is VisualClip => c.type === 'video' || c.type === 'image');
  await Promise.all(
    needed.map(async (clip) => {
      frames.set(clip.id, await sourceFor(project, clip));
    }),
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return '';
  renderFrame(ctx, project, t, {
    width,
    height,
    getFrame: (c) => frames.get(c.id) ?? null,
    getEndFrame: (c) => frames.get(c.id) ?? null,
    isMissing: () => false,
  });
  return canvas.toDataURL('image/jpeg', opts.quality ?? 0.82);
}
