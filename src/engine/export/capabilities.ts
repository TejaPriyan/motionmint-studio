import { outputSize } from '../../core/constants.ts';
import type { FrameRate, Project } from '../../core/types.ts';
import { getProjectDuration } from '../../core/project.ts';

export type ExportFormat = 'mp4' | 'webm';
export type ExportQuality = 'draft' | 'standard' | 'high';
export type AudioCodec = 'aac' | 'opus';

export interface ExportOptions {
  format: ExportFormat;
  /** Short side in px. */
  resolution: number;
  fps: FrameRate;
  quality: ExportQuality;
}

export interface FormatSupport {
  format: ExportFormat;
  available: boolean;
  /** Plain-language label that names what will really be written. */
  label: string;
  extension: 'mp4' | 'webm';
  /** How the file is produced. */
  method: string;
  /** Why this format cannot be used right now. */
  reason?: string;
  /** Things worth knowing before choosing it. */
  notes: string[];
  /** Concrete encoder settings (only for the MP4 path). */
  avcCodec?: string;
  audioCodec?: AudioCodec | null;
  recorderMime?: string;
}

const BITS_PER_PIXEL: Record<ExportQuality, number> = { draft: 0.05, standard: 0.09, high: 0.14 };

export function videoBitrate(width: number, height: number, fps: number, quality: ExportQuality): number {
  return Math.round(Math.min(60_000_000, Math.max(600_000, width * height * fps * BITS_PER_PIXEL[quality])));
}

/** H.264 levels: [level_idc, max macroblocks/s, max frame size in macroblocks]. */
const AVC_LEVELS: [number, number, number][] = [
  [0x1e, 40500, 1620],
  [0x1f, 108000, 3600],
  [0x20, 216000, 5120],
  [0x28, 245760, 8192],
  [0x2a, 522240, 8704],
  [0x32, 589824, 22080],
  [0x33, 983040, 36864],
  [0x34, 2073600, 36864],
];

export function avcLevelFor(width: number, height: number, fps: number): number {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const hit = AVC_LEVELS.find(([, mbps, fs]) => mbs <= fs && mbs * fps <= mbps);
  return (hit ?? AVC_LEVELS[AVC_LEVELS.length - 1]!)[0];
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/** Candidate H.264 codec strings, best first (High, Main, Constrained Baseline). */
export function avcCandidates(width: number, height: number, fps: number): string[] {
  const level = avcLevelFor(width, height, fps);
  const higher = AVC_LEVELS.map(([l]) => l).filter((l) => l >= level);
  const out: string[] = [];
  for (const l of higher.slice(0, 3)) {
    out.push(`avc1.6400${hex2(l)}`, `avc1.4d00${hex2(l)}`, `avc1.42e0${hex2(l)}`);
  }
  return out;
}

export function hasWebCodecs(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined' && typeof EncodedVideoChunk !== 'undefined';
}

export function avcEncoderConfig(codec: string, width: number, height: number, fps: number, bitrate: number, latency: 'quality' | 'realtime' = 'quality'): VideoEncoderConfig {
  return { codec, width, height, bitrate, framerate: fps, latencyMode: latency, bitrateMode: 'variable', avc: { format: 'avc' } } as VideoEncoderConfig;
}

async function findAvc(width: number, height: number, fps: number, bitrate: number): Promise<string | null> {
  for (const codec of avcCandidates(width, height, fps)) {
    try {
      const res = await VideoEncoder.isConfigSupported(avcEncoderConfig(codec, width, height, fps, bitrate));
      if (res.supported) return codec;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

async function audioCodecSupport(): Promise<{ aac: boolean; opus: boolean }> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return { aac: false, opus: false };
  const test = async (codec: string) => {
    try {
      return !!(await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })).supported;
    } catch {
      return false;
    }
  };
  return { aac: await test('mp4a.40.2'), opus: await test('opus') };
}

const RECORDER_MIMES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

export function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
  return RECORDER_MIMES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export function projectHasAudio(project: Project): boolean {
  for (const t of project.tracks) {
    if (t.muted || t.kind === 'overlay') continue;
    for (const c of t.clips) {
      if (c.type === 'audio' && !c.muted) return true;
      if (c.type === 'video' && !c.muted) {
        const a = project.assets.find((x) => x.id === c.assetId);
        if (a?.hasAudio) return true;
      }
    }
  }
  return false;
}

/**
 * What can this browser genuinely export for these settings? Nothing here is
 * assumed: encoders are probed with isConfigSupported / isTypeSupported.
 */
export async function detectFormats(project: Project, opts: ExportOptions): Promise<FormatSupport[]> {
  const { width, height } = outputSize(project.settings.aspect, opts.resolution);
  const hasAudio = projectHasAudio(project) && getProjectDuration(project) > 0;
  const results: FormatSupport[] = [];

  // ---- MP4 (H.264) through WebCodecs + our own muxer
  const mp4: FormatSupport = { format: 'mp4', available: false, label: 'MP4 (H.264)', extension: 'mp4', method: 'Rendered frame by frame in your browser', notes: [] };
  if (!window.isSecureContext) {
    mp4.reason = 'MP4 export needs a secure page (https:// or http://localhost). This page is not served securely.';
  } else if (!hasWebCodecs()) {
    mp4.reason = "This browser doesn't support WebCodecs, which MP4 export relies on. Use a current Chrome, Edge or Safari.";
  } else {
    const codec = await findAvc(width, height, opts.fps, videoBitrate(width, height, opts.fps, opts.quality));
    if (!codec) {
      mp4.reason = `This browser cannot encode H.264 at ${width}x${height} / ${opts.fps} fps. Try a lower resolution or frame rate.`;
    } else {
      const audio = await audioCodecSupport();
      mp4.avcCodec = codec;
      if (!hasAudio) {
        mp4.audioCodec = null;
        mp4.available = true;
        mp4.label = 'MP4 (H.264, no audio)';
        mp4.notes.push('Your project has no audio, so the file has a video track only.');
      } else if (audio.aac) {
        mp4.audioCodec = 'aac';
        mp4.available = true;
        mp4.label = 'MP4 (H.264 + AAC)';
        mp4.notes.push('Plays almost everywhere, including phones, social apps and editors.');
      } else if (audio.opus) {
        mp4.audioCodec = 'opus';
        mp4.available = true;
        mp4.label = 'MP4 (H.264 + Opus audio)';
        mp4.notes.push('This browser cannot encode AAC, so audio is stored as Opus. It plays in Chrome, Edge, Firefox and VLC, but QuickTime may play it silently.');
      } else {
        mp4.reason = 'This browser cannot encode audio for MP4. Remove audio from the project or export WebM.';
      }
      if (mp4.available) mp4.notes.push('Frame-accurate: every frame is rendered exactly, at any speed your device manages.');
    }
  }
  results.push(mp4);

  // ---- WebM through real-time recording
  const mime = pickRecorderMime();
  const webm: FormatSupport = {
    format: 'webm',
    available: !!mime && typeof HTMLCanvasElement.prototype.captureStream === 'function',
    label: mime?.includes('vp9') ? 'WebM (VP9' + (hasAudio ? ' + Opus)' : ')') : mime ? 'WebM (VP8' + (hasAudio ? ' + Opus)' : ')') : 'WebM',
    extension: 'webm',
    method: 'Recorded in real time by the browser',
    notes: ['Takes as long as your video lasts, and the tab must stay visible while it records.', 'Plays in browsers, VLC and most editors, but not in QuickTime or some social apps.'],
    recorderMime: mime ?? undefined,
  };
  if (!webm.available) webm.reason = 'This browser cannot record video from a canvas (MediaRecorder with WebM is unavailable).';
  results.push(webm);
  return results;
}

export function exportFileName(projectName: string, ext: string): string {
  const base = projectName.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').slice(0, 60) || 'motionmint-video';
  return `${base}.${ext}`;
}
