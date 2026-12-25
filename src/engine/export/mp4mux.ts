/**
 * A small, dependency-free MP4 (ISO BMFF) muxer for ONE H.264 video track and
 * an optional AAC or Opus audio track. Output is a classic "fast start" file:
 * ftyp, moov, then mdat, with every sample stored in presentation order.
 *
 * The encoder (WebCodecs) hands us AVCC-format H.264 samples plus the
 * avcC decoder record, and raw AAC / Opus packets. Frame reordering (B-frames)
 * is not supported: timestamps must increase in decode order, otherwise
 * `ReorderedFramesError` is thrown so the caller can re-encode without them.
 */

export class ReorderedFramesError extends Error {
  constructor() {
    super('The video encoder produced re-ordered frames, which this MP4 writer does not support.');
    this.name = 'ReorderedFramesError';
  }
}

export interface Mp4VideoConfig {
  width: number;
  height: number;
  /** AVCDecoderConfigurationRecord (the `description` of the encoder's decoderConfig). */
  avcC: Uint8Array;
}

export interface Mp4AudioConfig {
  codec: 'aac' | 'opus';
  channels: number;
  sampleRate: number;
  /** AAC: AudioSpecificConfig. Opus: optional OpusHead (used for the pre-skip). */
  description?: Uint8Array;
}

interface Sample {
  data: Uint8Array;
  /** Presentation timestamp in microseconds. */
  ts: number;
  /** Duration in microseconds. */
  dur: number;
  key: boolean;
}

/* ------------------------------------------------------------ byte helpers */

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u8 = (...n: number[]) => Uint8Array.from(n);
const u16 = (n: number) => u8((n >> 8) & 255, n & 255);
const u32 = (n: number) => u8((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const zeros = (n: number) => new Uint8Array(n);

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function box(type: string, ...children: Uint8Array[]): Uint8Array {
  const payload = concat(children);
  const out = new Uint8Array(8 + payload.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set(ascii(type), 4);
  out.set(payload, 8);
  return out;
}
const fullBox = (type: string, version: number, flags: number, ...children: Uint8Array[]) =>
  box(type, u8(version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255), ...children);

const MATRIX = concat([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);

/** MPEG-4 descriptor with a single-byte length (all of ours are < 128 bytes). */
function descriptor(tag: number, ...payload: Uint8Array[]): Uint8Array {
  const body = concat(payload);
  if (body.length > 127) throw new Error('descriptor too large');
  return concat([u8(tag, body.length), body]);
}

/* --------------------------------------------------------------- the muxer */

export class Mp4Muxer {
  private readonly video: Mp4VideoConfig;
  private readonly audio: Mp4AudioConfig | undefined;
  private vSamples: Sample[] = [];
  private aSamples: Sample[] = [];

  constructor(opts: { video: Mp4VideoConfig; audio?: Mp4AudioConfig }) {
    this.video = opts.video;
    this.audio = opts.audio;
  }

  get videoSampleCount(): number {
    return this.vSamples.length;
  }
  get audioSampleCount(): number {
    return this.aSamples.length;
  }

  addVideoSample(data: Uint8Array, timestampUs: number, durationUs: number, isKey: boolean): void {
    const prev = this.vSamples[this.vSamples.length - 1];
    if (prev && timestampUs <= prev.ts) throw new ReorderedFramesError();
    this.vSamples.push({ data, ts: timestampUs, dur: durationUs, key: isKey });
  }

  addAudioSample(data: Uint8Array, timestampUs: number, durationUs: number): void {
    if (!this.audio) throw new Error('This muxer was created without an audio track.');
    this.aSamples.push({ data, ts: timestampUs, dur: durationUs, key: true });
  }

  /** Builds the finished file. */
  finalize(): Blob {
    if (!this.vSamples.length) throw new Error('No video frames were written.');
    const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'));
    const tracks: { id: number; samples: Sample[]; timescale: number; kind: 'video' | 'audio' }[] = [
      { id: 1, samples: this.vSamples, timescale: 90000, kind: 'video' },
    ];
    if (this.audio && this.aSamples.length) tracks.push({ id: 2, samples: this.aSamples, timescale: this.audio.sampleRate, kind: 'audio' });

    // Pass 1: build moov with zero chunk offsets to learn its size.
    const sizes = tracks.map((t) => t.samples.reduce((n, s) => n + s.data.length, 0));
    const build = (offsets: number[]) => this.buildMoov(tracks, offsets);
    const moovLen = build(tracks.map(() => 0)).length;
    const mdatHeader = 8;
    const base = ftyp.length + moovLen + mdatHeader;
    const offsets: number[] = [];
    let cursor = base;
    for (const size of sizes) {
      offsets.push(cursor);
      cursor += size;
    }
    const moov = build(offsets);
    const mdatSize = mdatHeader + sizes.reduce((a, b) => a + b, 0);
    if (mdatSize > 0xffffffff) throw new Error('The video is too large for a single MP4 file in this browser.');
    const mdatHead = new Uint8Array(8);
    new DataView(mdatHead.buffer).setUint32(0, mdatSize);
    mdatHead.set(ascii('mdat'), 4);
    const parts: BlobPart[] = [ftyp as BlobPart, moov as BlobPart, mdatHead as BlobPart];
    for (const t of tracks) for (const s of t.samples) parts.push(s.data as BlobPart);
    return new Blob(parts, { type: 'video/mp4' });
  }

  /* --------------------------------------------------------------- moov */

  private buildMoov(tracks: { id: number; samples: Sample[]; timescale: number; kind: 'video' | 'audio' }[], chunkOffsets: number[]): Uint8Array {
    const MOVIE_TS = 1000;
    const durations = tracks.map((t) => this.trackDuration(t.samples, t.timescale));
    const movieDur = Math.max(...durations.map((d, i) => Math.round((d / tracks[i]!.timescale) * MOVIE_TS)));
    const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(MOVIE_TS), u32(movieDur), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(tracks.length + 1));
    const traks = tracks.map((t, i) => this.buildTrak(t, durations[i]!, Math.round((durations[i]! / t.timescale) * MOVIE_TS), chunkOffsets[i]!));
    return box('moov', mvhd, ...traks);
  }

  /** Sum of sample durations in the track's timescale (deltas come from real timestamps). */
  private trackDuration(samples: Sample[], timescale: number): number {
    return this.deltas(samples, timescale).reduce((a, b) => a + b, 0);
  }

  private deltas(samples: Sample[], timescale: number): number[] {
    const toTs = (us: number) => Math.round((us * timescale) / 1e6);
    const out: number[] = [];
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i]!;
      const next = samples[i + 1];
      const d = next ? toTs(next.ts) - toTs(s.ts) : Math.max(1, toTs(s.dur));
      out.push(Math.max(1, d));
    }
    return out;
  }

  private buildTrak(t: { id: number; samples: Sample[]; timescale: number; kind: 'video' | 'audio' }, mediaDur: number, trackDurMs: number, chunkOffset: number): Uint8Array {
    const isVideo = t.kind === 'video';
    const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(t.id), u32(0), u32(trackDurMs), zeros(8), u16(0), u16(0), u16(isVideo ? 0 : 0x0100), u16(0), MATRIX, u32(isVideo ? this.video.width << 16 : 0), u32(isVideo ? this.video.height << 16 : 0));
    const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(t.timescale), u32(mediaDur), u16(0x55c4), u16(0));
    const hdlr = fullBox('hdlr', 0, 0, u32(0), ascii(isVideo ? 'vide' : 'soun'), zeros(12), ascii(isVideo ? 'VideoHandler\0' : 'SoundHandler\0'));
    const mhd = isVideo ? fullBox('vmhd', 0, 1, u16(0), zeros(6)) : fullBox('smhd', 0, 0, u16(0), u16(0));
    const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));
    const stbl = box('stbl', this.buildStsd(isVideo), this.buildStts(t.samples, t.timescale), ...(isVideo ? [this.buildStss(t.samples)] : []), fullBox('stsc', 0, 0, u32(1), u32(1), u32(t.samples.length), u32(1)), this.buildStsz(t.samples), fullBox('stco', 0, 0, u32(1), u32(chunkOffset)));
    const minf = box('minf', mhd, dinf, stbl);
    return box('trak', tkhd, box('mdia', mdhd, hdlr, minf));
  }

  private buildStsd(isVideo: boolean): Uint8Array {
    if (isVideo) {
      const v = this.video;
      const entry = box('avc1', zeros(6), u16(1), zeros(16), u16(v.width), u16(v.height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), zeros(32), u16(0x0018), u16(0xffff), box('avcC', v.avcC));
      return fullBox('stsd', 0, 0, u32(1), entry);
    }
    const a = this.audio!;
    const head = [zeros(6), u16(1), zeros(8), u16(a.channels), u16(16), u16(0), u16(0), u32(Math.min(a.sampleRate, 65535) << 16)];
    if (a.codec === 'aac') {
      const asc = a.description && a.description.length ? a.description : defaultAsc(a.sampleRate, a.channels);
      const esds = fullBox('esds', 0, 0, descriptor(0x03, u16(2), u8(0), descriptor(0x04, u8(0x40, 0x15), zeros(3), u32(0), u32(a.channels * 64000), descriptor(0x05, asc)), descriptor(0x06, u8(0x02))));
      return fullBox('stsd', 0, 0, u32(1), box('mp4a', ...head, esds));
    }
    const { preSkip, inputRate } = parseOpusHead(a.description);
    const dOps = box('dOps', u8(0, a.channels), u16(preSkip), u32(inputRate), u16(0), u8(0));
    return fullBox('stsd', 0, 0, u32(1), box('Opus', ...head, dOps));
  }

  private buildStts(samples: Sample[], timescale: number): Uint8Array {
    const runs: [number, number][] = [];
    for (const d of this.deltas(samples, timescale)) {
      const last = runs[runs.length - 1];
      if (last && last[1] === d) last[0]++;
      else runs.push([1, d]);
    }
    const body = new Uint8Array(runs.length * 8);
    const dv = new DataView(body.buffer);
    runs.forEach(([count, delta], i) => {
      dv.setUint32(i * 8, count);
      dv.setUint32(i * 8 + 4, delta);
    });
    return fullBox('stts', 0, 0, u32(runs.length), body);
  }

  private buildStss(samples: Sample[]): Uint8Array {
    const keys: number[] = [];
    samples.forEach((s, i) => {
      if (s.key) keys.push(i + 1);
    });
    if (!keys.length || keys[0] !== 1) keys.unshift(1); // the first frame of a stream is always a sync sample
    const body = new Uint8Array(keys.length * 4);
    const dv = new DataView(body.buffer);
    keys.forEach((k, i) => dv.setUint32(i * 4, k));
    return fullBox('stss', 0, 0, u32(keys.length), body);
  }

  private buildStsz(samples: Sample[]): Uint8Array {
    const body = new Uint8Array(samples.length * 4);
    const dv = new DataView(body.buffer);
    samples.forEach((s, i) => dv.setUint32(i * 4, s.data.length));
    return fullBox('stsz', 0, 0, u32(0), u32(samples.length), body);
  }
}

/* ------------------------------------------------------------------ audio */

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** AudioSpecificConfig for AAC-LC, used only if the encoder does not provide one. */
export function defaultAsc(sampleRate: number, channels: number): Uint8Array {
  const idx = Math.max(0, AAC_RATES.indexOf(sampleRate));
  const aot = 2;
  return u8((aot << 3) | (idx >> 1), ((idx & 1) << 7) | (channels << 3));
}

function parseOpusHead(desc?: Uint8Array): { preSkip: number; inputRate: number } {
  if (desc && desc.length >= 16 && String.fromCharCode(...desc.slice(0, 8)) === 'OpusHead') {
    const dv = new DataView(desc.buffer, desc.byteOffset, desc.byteLength);
    return { preSkip: dv.getUint16(10, true), inputRate: dv.getUint32(12, true) || 48000 };
  }
  return { preSkip: 312, inputRate: 48000 };
}

/* ------------------------------------------------------------ test helper */

/** Minimal box walker used by tests and by the post-export sanity check. */
export function listBoxes(bytes: Uint8Array, start = 0, end = bytes.length): { type: string; start: number; size: number }[] {
  const out: { type: string; start: number; size: number }[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = start;
  while (p + 8 <= end) {
    const size = dv.getUint32(p);
    const type = String.fromCharCode(bytes[p + 4]!, bytes[p + 5]!, bytes[p + 6]!, bytes[p + 7]!);
    if (size < 8 || p + size > end) break;
    out.push({ type, start: p, size });
    p += size;
  }
  return out;
}
