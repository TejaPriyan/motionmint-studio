import type { Asset, AssetKind } from '../core/types.ts';
import { uid } from '../core/util.ts';
import { computePeaks, decodeAudioBlob, peaksCountFor } from './waveform.ts';

const THUMB = 320;

function thumbFrom(source: CanvasImageSource, sw: number, sh: number, maxSide = THUMB): string | undefined {
  try {
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * scale));
    c.height = Math.max(1, Math.round(sh * scale));
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(source, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.78);
  } catch {
    return undefined;
  }
}

function waitFor(target: EventTarget, ok: string, bad: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('timeout'));
    }, ms);
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onBad = () => {
      cleanup();
      reject(new Error('decode'));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(ok, onOk);
      target.removeEventListener(bad, onBad);
    };
    target.addEventListener(ok, onOk, { once: true });
    target.addEventListener(bad, onBad, { once: true });
  });
}

async function probeImage(file: File): Promise<Partial<Asset>> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error('empty');
    return { width: w, height: h, duration: 0, hasAudio: false, thumbnail: thumbFrom(img, w, h) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Best-effort check for whether an MP4/MOV container declares an audio handler (`soun`) in its `moov` box.
 * Returns null if the container is not ISO BMFF or is too large / unreadable so the caller can fall back.
 */
export async function probeMp4HasAudio(blob: Blob): Promise<boolean | null> {
  try {
    let pos = 0;
    let seenFtyp = false;
    let boxes = 0;
    while (pos + 8 <= blob.size && boxes < 64) {
      const head = new DataView(await blob.slice(pos, pos + 16).arrayBuffer());
      if (head.byteLength < 8) break;
      let size = head.getUint32(0);
      const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7));
      if (size === 1 && head.byteLength >= 16) size = head.getUint32(8) * 2 ** 32 + head.getUint32(12);
      else if (size === 0) size = blob.size - pos;
      if (size < 8) break;
      if (type === 'ftyp') seenFtyp = true;
      if (type === 'moov') {
        if (!seenFtyp || size > 8 * 1024 * 1024) return null;
        const bytes = new Uint8Array(await blob.slice(pos, pos + size).arrayBuffer());
        // Look for the 4-byte handler type 'soun' (0x73 0x6f 0x75 0x6e) inside moov.
        for (let i = 0; i + 4 <= bytes.length; i++) {
          if (bytes[i] === 0x73 && bytes[i + 1] === 0x6f && bytes[i + 2] === 0x75 && bytes[i + 3] === 0x6e) return true;
        }
        return false;
      }
      pos += size;
      boxes++;
    }
    return null;
  } catch {
    return null;
  }
}

async function probeVideo(file: File): Promise<Partial<Asset>> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    video.src = url;
    await waitFor(video, 'loadeddata', 'error', 20000);
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('duration');
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) throw new Error('no video track');
    let thumbnail: string | undefined;
    try {
      const target = Math.min(duration * 0.1, 1);
      if (target > 0.01) {
        const seeking = waitFor(video, 'seeked', 'error', 8000);
        video.currentTime = target;
        await seeking;
      }
      thumbnail = thumbFrom(video, w, h);
    } catch {
      thumbnail = thumbFrom(video, w, h);
    }
    const v = video as HTMLVideoElement & { audioTracks?: { length: number }; mozHasAudio?: boolean };
    let hasAudio: boolean;
    if (typeof v.mozHasAudio === 'boolean') hasAudio = v.mozHasAudio;
    else if (v.audioTracks) hasAudio = v.audioTracks.length > 0;
    else {
      const containerAudio = await probeMp4HasAudio(file);
      hasAudio = containerAudio ?? true;
    }
    return { width: w, height: h, duration, hasAudio, thumbnail };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function probeAudio(file: File): Promise<Partial<Asset>> {
  const url = URL.createObjectURL(file);
  const audio = document.createElement('audio');
  audio.preload = 'metadata';
  let duration = 0;
  try {
    audio.src = url;
    await waitFor(audio, 'loadedmetadata', 'error', 15000);
    duration = audio.duration;
  } catch {
    duration = 0;
  } finally {
    audio.removeAttribute('src');
    audio.load();
    URL.revokeObjectURL(url);
  }
  let peaks: number[] | undefined;
  try {
    // Decoding loads the whole file into memory, so skip the waveform for very big files.
    if (file.size <= 150 * 1024 * 1024) {
      const buffer = await decodeAudioBlob(file);
      if (!Number.isFinite(duration) || duration <= 0) duration = buffer.duration;
      peaks = computePeaks(buffer, peaksCountFor(buffer.duration));
    }
  } catch {
    peaks = undefined;
  }
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('decode');
  return { duration, width: 0, height: 0, hasAudio: true, peaks };
}

/** Reads real metadata from the file. Throws a user-readable Error if the browser cannot decode it. */
export async function probeFile(file: File, kind: AssetKind): Promise<Asset> {
  let info: Partial<Asset>;
  try {
    info = kind === 'image' ? await probeImage(file) : kind === 'video' ? await probeVideo(file) : await probeAudio(file);
  } catch (err) {
    const why = err instanceof Error && err.message === 'timeout' ? 'took too long to open' : "could not be decoded by this browser";
    const hint = kind === 'video' ? ' Try MP4 (H.264) or WebM.' : kind === 'audio' ? ' Try MP3, WAV, M4A or OGG.' : ' Try JPEG, PNG or WebP.';
    throw new Error(`${file.name} ${why}.${hint}`);
  }
  return {
    id: uid('ast'),
    kind,
    name: file.name,
    mime: file.type || (kind === 'image' ? 'image/*' : kind === 'video' ? 'video/*' : 'audio/*'),
    size: file.size,
    duration: info.duration ?? 0,
    width: info.width ?? 0,
    height: info.height ?? 0,
    hasAudio: info.hasAudio ?? kind !== 'image',
    thumbnail: info.thumbnail,
    peaks: info.peaks,
  };
}
