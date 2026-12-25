import { MAX_FILE_BYTES, WARN_FILE_BYTES } from '../core/constants.ts';
import type { AssetKind } from '../core/types.ts';
import { formatBytes } from '../core/util.ts';

export const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp'];
export const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'webm', 'ogv'];
export const AUDIO_EXT = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'weba'];

/** Value for <input accept>. */
export const ACCEPT_ALL = ['image/*', 'video/*', 'audio/*', ...[...IMAGE_EXT, ...VIDEO_EXT, ...AUDIO_EXT].map((e) => `.${e}`)].join(',');
export const ACCEPT_VISUAL = ['image/*', 'video/*', ...[...IMAGE_EXT, ...VIDEO_EXT].map((e) => `.${e}`)].join(',');
export const ACCEPT_AUDIO = ['audio/*', ...AUDIO_EXT.map((e) => `.${e}`)].join(',');

export const SUPPORTED_SUMMARY = 'JPG, PNG, WebP, GIF, MP4, MOV, WebM, MP3, WAV, M4A, AAC, OGG or FLAC';

export interface ImportIssue {
  fileName: string;
  message: string;
  severity: 'error' | 'warning';
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

export function classifyFile(file: { name: string; type: string }): AssetKind | null {
  const type = (file.type || '').toLowerCase();
  const ext = extOf(file.name);
  if (type === 'image/heic' || type === 'image/heif' || ext === 'heic' || ext === 'heif') return null;
  if (type.startsWith('image/') && type !== 'image/svg+xml' && type !== 'image/tiff') return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  if (AUDIO_EXT.includes(ext)) return 'audio';
  return null;
}

export type Validation = { ok: true; kind: AssetKind; warning?: string } | { ok: false; message: string };

/** Fast, synchronous checks. Decoding problems are reported later by the prober. */
export function validateFile(file: { name: string; type: string; size: number }, allowed: AssetKind[] = ['image', 'video', 'audio']): Validation {
  const ext = extOf(file.name);
  if (ext === 'heic' || ext === 'heif' || file.type === 'image/heic' || file.type === 'image/heif') {
    return { ok: false, message: `${file.name} is a HEIC photo, which browsers cannot open. Export it as JPEG or PNG first.` };
  }
  const kind = classifyFile(file);
  if (!kind) {
    const hint = ['mkv', 'avi', 'wmv', 'flv'].includes(ext) ? ` ${ext.toUpperCase()} video is not supported by browsers - convert it to MP4 (H.264) or WebM.` : '';
    return { ok: false, message: `${file.name} is not a supported file type.${hint} Use ${SUPPORTED_SUMMARY}.` };
  }
  if (!allowed.includes(kind)) {
    const want = allowed.includes('audio') && allowed.length === 1 ? 'an audio file' : 'a photo or video';
    return { ok: false, message: `${file.name} is ${kind === 'audio' ? 'an audio file' : kind === 'image' ? 'a photo' : 'a video'}, but this slot needs ${want}.` };
  }
  if (file.size === 0) return { ok: false, message: `${file.name} is empty.` };
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, message: `${file.name} is ${formatBytes(file.size)}, which is over the ${formatBytes(MAX_FILE_BYTES)} limit. Trim or compress it first.` };
  }
  if (file.size > WARN_FILE_BYTES) {
    return { ok: true, kind, warning: `${file.name} is large (${formatBytes(file.size)}). Preview and export may be slow.` };
  }
  return { ok: true, kind };
}
