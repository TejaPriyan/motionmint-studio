import { getAsset } from '../../core/project.ts';
import type { Asset, AudioClip, Project, VisualClip } from '../../core/types.ts';
import type { MediaLibrary } from '../../media/library.ts';
import { decodeAudioBlob } from '../../media/waveform.ts';

export const MIX_RATE = 48000;

interface Source {
  clip: AudioClip | VisualClip;
  asset: Asset;
}

/** Every clip that can contribute sound: audio clips and un-muted video clips on un-muted tracks. */
export function collectAudioSources(project: Project): Source[] {
  const out: Source[] = [];
  for (const track of project.tracks) {
    if (track.muted || track.kind === 'overlay') continue;
    for (const clip of track.clips) {
      if (clip.type !== 'audio' && clip.type !== 'video') continue;
      if (clip.muted || clip.volume <= 0) continue;
      const asset = getAsset(project, clip.assetId);
      if (!asset || asset.placeholder || (clip.type === 'video' && !asset.hasAudio)) continue;
      out.push({ clip, asset });
    }
  }
  return out;
}

export interface MixResult {
  /** null when there is no audible source (or none could be decoded). */
  buffer: AudioBuffer | null;
  /** Names of media whose audio could not be decoded and was left out. */
  skipped: string[];
}

/**
 * Renders the project's audio offline: every clip is placed at its timeline
 * position with its source offset, volume and fade-in / fade-out applied.
 */
export async function mixAudio(
  project: Project,
  library: MediaLibrary,
  duration: number,
  opts: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {},
): Promise<MixResult> {
  const sources = collectAudioSources(project);
  const skipped: string[] = [];
  if (!sources.length || duration <= 0) return { buffer: null, skipped };

  const decoded = new Map<string, AudioBuffer | null>();
  const unique = [...new Set(sources.map((s) => s.asset.id))];
  let done = 0;
  for (const id of unique) {
    if (opts.signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const asset = getAsset(project, id)!;
    const blob = library.getBlob(id);
    let buf: AudioBuffer | null = null;
    if (blob) {
      try {
        buf = await decodeAudioBlob(blob, MIX_RATE);
      } catch {
        buf = null;
      }
    }
    if (!buf) skipped.push(asset.name);
    decoded.set(id, buf);
    opts.onProgress?.(++done / (unique.length + 1));
  }
  if (![...decoded.values()].some(Boolean)) return { buffer: null, skipped };

  const length = Math.max(1, Math.ceil(duration * MIX_RATE));
  const ctx = new OfflineAudioContext(2, length, MIX_RATE);
  for (const { clip, asset } of sources) {
    const buf = decoded.get(asset.id);
    if (!buf) continue;
    if (clip.srcIn >= buf.duration - 0.001) continue;
    const playDur = Math.min(clip.duration, buf.duration - clip.srcIn);
    if (playDur <= 0.001) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    src.connect(gain);
    gain.connect(ctx.destination);
    const start = clip.start;
    const end = clip.start + playDur;
    const vol = clip.volume;
    // Fades share the clip; if they would overlap, shrink both proportionally.
    let fadeIn = Math.max(0, clip.fadeIn);
    let fadeOut = Math.max(0, clip.fadeOut);
    if (fadeIn + fadeOut > playDur) {
      const k = playDur / (fadeIn + fadeOut);
      fadeIn *= k;
      fadeOut *= k;
    }
    if (fadeIn > 0) {
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(vol, start + fadeIn);
    } else gain.gain.setValueAtTime(vol, start);
    if (fadeOut > 0) {
      gain.gain.setValueAtTime(vol, Math.max(start + fadeIn, end - fadeOut));
      gain.gain.linearRampToValueAtTime(0, end);
    }
    src.start(start, Math.max(0, clip.srcIn), playDur);
  }
  const rendered = await ctx.startRendering();
  opts.onProgress?.(1);

  // Several loud sources can sum past full scale: scale the whole mix down instead of letting it clip.
  let peak = 0;
  for (let c = 0; c < rendered.numberOfChannels; c++) {
    const data = rendered.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]!);
      if (v > peak) peak = v;
    }
  }
  if (peak > 0.99) {
    const k = 0.99 / peak;
    for (let c = 0; c < rendered.numberOfChannels; c++) {
      const data = rendered.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i]! *= k;
    }
  }
  return { buffer: rendered, skipped };
}
