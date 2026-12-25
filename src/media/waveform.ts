/** Audio decoding helpers: waveform peaks for the timeline and decoded buffers for export. */

const DECODE_RATE = 48000;

/** Decodes any audio (or the audio track of a video) the browser can play. */
export async function decodeAudioBlob(blob: Blob, sampleRate = DECODE_RATE): Promise<AudioBuffer> {
  const Ctor = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Ctor) throw new Error('This browser cannot decode audio.');
  const ctx = new Ctor(2, 1, sampleRate);
  const data = await blob.arrayBuffer();
  return await ctx.decodeAudioData(data);
}

/** Max-abs peaks, normalised to 0..1, rounded to keep the saved project small. */
export function computePeaks(buffer: AudioBuffer, count: number): number[] {
  const n = Math.max(1, count);
  const out = new Array<number>(n).fill(0);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  const block = Math.max(1, Math.floor(buffer.length / n));
  let max = 0;
  for (let i = 0; i < n; i++) {
    const start = i * block;
    const end = Math.min(buffer.length, start + block);
    let peak = 0;
    for (const ch of channels) {
      // Sample at most ~200 values per block: plenty for a thumbnail-sized waveform.
      const stride = Math.max(1, Math.floor((end - start) / 200));
      for (let j = start; j < end; j += stride) {
        const v = Math.abs(ch[j] ?? 0);
        if (v > peak) peak = v;
      }
    }
    out[i] = peak;
    if (peak > max) max = peak;
  }
  if (max <= 0) return out;
  return out.map((v) => Math.round((v / max) * 100) / 100);
}

export function peaksCountFor(duration: number): number {
  return Math.min(3000, Math.max(120, Math.ceil(duration * 20)));
}
