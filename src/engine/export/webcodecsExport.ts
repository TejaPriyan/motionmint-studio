/**
 * Frame-accurate MP4 export. Every output frame is rendered by the same
 * compositor as the preview at an exact timestamp, encoded to H.264 by the
 * browser's WebCodecs encoder, and written to an MP4 by our own muxer. Audio
 * is mixed offline and encoded to AAC (or Opus when AAC is unavailable).
 */
import { renderFrame, type RenderEnv } from '../compositor.ts';
import { ResourceManager } from '../resources.ts';
import { avcEncoderConfig, type AudioCodec } from './capabilities.ts';
import { MIX_RATE, mixAudio } from './audioMix.ts';
import { Mp4Muxer, ReorderedFramesError } from './mp4mux.ts';
import { ExportCancelledError, sleep, throwIfAborted, type ExportJob, type ExportResult } from './types.ts';

interface EncodedSample {
  data: Uint8Array;
  ts: number;
  dur: number;
  key: boolean;
}

export interface Mp4ExportSettings {
  avcCodec: string;
  audioCodec: AudioCodec | null;
  latency: 'quality' | 'realtime';
}

/** Copies an encoder-provided buffer (so it stays valid after the callback returns). */
function toBytes(src: AllowSharedBufferSource | undefined): Uint8Array | undefined {
  if (!src) return undefined;
  const view = ArrayBuffer.isView(src) ? new Uint8Array(src.buffer, src.byteOffset, src.byteLength) : new Uint8Array(src);
  return new Uint8Array(view);
}

async function encodeAudio(buffer: AudioBuffer, codec: AudioCodec, signal: AbortSignal): Promise<{ samples: EncodedSample[]; description?: Uint8Array }> {
  const samples: EncodedSample[] = [];
  let description: Uint8Array | undefined;
  let error: Error | null = null;
  const defaultDur = codec === 'aac' ? Math.round((1024 * 1e6) / MIX_RATE) : 20000;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, ts: chunk.timestamp, dur: chunk.duration ?? defaultDur, key: true });
      const d = meta?.decoderConfig?.description;
      if (d && !description) description = toBytes(d);
    },
    error: (e) => {
      error = e;
    },
  });
  encoder.configure({ codec: codec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate: MIX_RATE, numberOfChannels: 2, bitrate: 128000 });
  const channels = [buffer.getChannelData(0), buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : buffer.getChannelData(0)];
  const block = MIX_RATE; // one second per AudioData
  try {
    for (let offset = 0; offset < buffer.length; offset += block) {
      throwIfAborted(signal);
      if (error) throw error;
      const frames = Math.min(block, buffer.length - offset);
      const planar = new Float32Array(frames * 2);
      planar.set(channels[0]!.subarray(offset, offset + frames), 0);
      planar.set(channels[1]!.subarray(offset, offset + frames), frames);
      const data = new AudioData({ format: 'f32-planar', sampleRate: MIX_RATE, numberOfFrames: frames, numberOfChannels: 2, timestamp: Math.round((offset * 1e6) / MIX_RATE), data: planar });
      try {
        encoder.encode(data);
      } finally {
        data.close();
      }
      while (encoder.encodeQueueSize > 8) {
        throwIfAborted(signal);
        if (error) throw error;
        await sleep(2);
      }
    }
    await encoder.flush();
    if (error) throw error;
  } finally {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch {
      /* already closed */
    }
  }
  return { samples, description };
}

export async function exportMp4(job: ExportJob, settings: Mp4ExportSettings): Promise<ExportResult> {
  const started = performance.now();
  const { project, width, height, fps, duration, signal, onProgress } = job;
  const warnings: string[] = [];
  const total = Math.max(1, Math.round(duration * fps));
  const frameUs = 1e6 / fps;

  onProgress({ stage: 'preparing', fraction: 0.01, message: 'Preparing media...' });

  // ---- audio first (it needs decoding anyway, and failures should surface early)
  let audioSamples: EncodedSample[] = [];
  let audioDescription: Uint8Array | undefined;
  if (settings.audioCodec) {
    onProgress({ stage: 'audio', fraction: 0.02, message: 'Mixing audio...' });
    const mix = await mixAudio(project, job.library, duration, { signal, onProgress: (f) => onProgress({ stage: 'audio', fraction: 0.02 + f * 0.05, message: 'Mixing audio...' }) });
    if (mix.skipped.length) warnings.push(`Audio could not be read from: ${mix.skipped.join(', ')}. It was left out of the export.`);
    if (mix.buffer) {
      onProgress({ stage: 'audio', fraction: 0.07, message: 'Encoding audio...' });
      const enc = await encodeAudio(mix.buffer, settings.audioCodec, signal);
      audioSamples = enc.samples;
      audioDescription = enc.description;
    }
  }
  throwIfAborted(signal);

  // ---- video
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Could not create a drawing surface for rendering.');
  const resources = new ResourceManager({ getProject: () => project, library: job.library, silent: true });
  const env: RenderEnv = {
    width,
    height,
    getFrame: (c) => resources.getFrame(c),
    getEndFrame: (c) => resources.getEndFrame(c),
    isMissing: (id) => job.library.isMissing(id),
  };

  const videoSamples: EncodedSample[] = [];
  let avcC: Uint8Array | undefined;
  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      videoSamples.push({ data, ts: chunk.timestamp, dur: chunk.duration ?? Math.round(frameUs), key: chunk.type === 'key' });
      const d = meta?.decoderConfig?.description;
      if (d && !avcC) avcC = toBytes(d);
    },
    error: (e) => {
      encoderError = e;
    },
  });
  encoder.configure(avcEncoderConfig(settings.avcCodec, width, height, fps, job.bitrate, settings.latency));

  const keyEvery = Math.max(1, Math.round(fps * 2));
  const renderStart = performance.now();
  try {
    for (let i = 0; i < total; i++) {
      throwIfAborted(signal);
      if (encoderError) throw encoderError;
      const t = i / fps;
      await resources.prepareFrame(project, t);
      renderFrame(ctx, project, t, env);
      const ts = Math.round(i * frameUs);
      const frame = new VideoFrame(canvas, { timestamp: ts, duration: Math.round((i + 1) * frameUs) - ts });
      try {
        encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
      } finally {
        frame.close();
      }
      while (encoder.encodeQueueSize > 6) {
        throwIfAborted(signal);
        if (encoderError) throw encoderError;
        await sleep(2);
      }
      if (i % 2 === 0 || i === total - 1) {
        const done = i + 1;
        const elapsed = (performance.now() - renderStart) / 1000;
        onProgress({
          stage: 'video',
          fraction: 0.08 + (done / total) * 0.84,
          message: `Rendering frame ${done} of ${total}`,
          frame: done,
          frames: total,
          etaSeconds: done >= 8 ? (elapsed / done) * (total - done) : undefined,
        });
      }
    }
    onProgress({ stage: 'finalizing', fraction: 0.93, message: 'Finishing video encoding...' });
    await encoder.flush();
    if (encoderError) throw encoderError;
  } finally {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch {
      /* already closed */
    }
    resources.dispose();
  }
  throwIfAborted(signal);

  if (!avcC) throw new Error('The H.264 encoder did not return its decoder configuration, so a valid MP4 cannot be written.');
  if (videoSamples.length < total) throw new Error(`The encoder returned ${videoSamples.length} of ${total} frames.`);

  onProgress({ stage: 'finalizing', fraction: 0.95, message: 'Writing MP4 file...' });
  const mux = new Mp4Muxer({
    video: { width, height, avcC },
    audio: audioSamples.length ? { codec: settings.audioCodec!, channels: 2, sampleRate: MIX_RATE, description: audioDescription } : undefined,
  });
  for (const s of videoSamples) mux.addVideoSample(s.data, s.ts, s.dur, s.key);
  for (const s of audioSamples) mux.addAudioSample(s.data, s.ts, s.dur);
  const blob = mux.finalize();

  const audioLabel = audioSamples.length ? (settings.audioCodec === 'aac' ? ' + AAC' : ' + Opus audio') : ', no audio';
  return {
    blob,
    format: 'mp4',
    description: `MP4 (H.264${audioLabel})`,
    mime: 'video/mp4',
    extension: 'mp4',
    width,
    height,
    fps,
    duration,
    hasAudio: audioSamples.length > 0,
    warnings,
    elapsed: (performance.now() - started) / 1000,
  };
}

export { ExportCancelledError, ReorderedFramesError };
