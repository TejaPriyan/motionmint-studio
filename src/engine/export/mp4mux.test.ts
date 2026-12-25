import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Mp4Muxer, ReorderedFramesError, defaultAsc, listBoxes } from './mp4mux.ts';

// A tiny but structurally valid AVCDecoderConfigurationRecord (SPS + PPS).
const AVCC = Uint8Array.from([1, 0x64, 0, 0x1f, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 0x1f, 1, 0, 2, 0x68, 0xee]);

function find(bytes: Uint8Array, path: string[]): { start: number; size: number } | undefined {
  let range = { start: 0, end: bytes.length };
  let found: { start: number; size: number } | undefined;
  for (const type of path) {
    const hit = listBoxes(bytes, range.start, range.end).find((b) => b.type === type);
    if (!hit) return undefined;
    found = hit;
    // stsd & dref contain a 8-byte full-box header + entry count before their children
    range = { start: hit.start + 8, end: hit.start + hit.size };
  }
  return found;
}

async function sampleFile(opts: { audio?: 'aac' | 'opus'; frames?: number } = {}) {
  const frames = opts.frames ?? 30;
  const mux = new Mp4Muxer({
    video: { width: 640, height: 360, avcC: AVCC },
    audio: opts.audio ? { codec: opts.audio, channels: 2, sampleRate: 48000, description: opts.audio === 'aac' ? defaultAsc(48000, 2) : undefined } : undefined,
  });
  for (let i = 0; i < frames; i++) mux.addVideoSample(new Uint8Array(100 + i).fill(i), Math.round((i * 1e6) / 30), Math.round(1e6 / 30), i % 10 === 0);
  if (opts.audio) for (let i = 0; i < 50; i++) mux.addAudioSample(new Uint8Array(40).fill(200), Math.round((i * 1024 * 1e6) / 48000), Math.round((1024 * 1e6) / 48000));
  const blob = mux.finalize();
  return new Uint8Array(await blob.arrayBuffer());
}

describe('Mp4Muxer', () => {
  test('writes ftyp, moov, mdat in fast-start order', async () => {
    const bytes = await sampleFile();
    assert.deepEqual(listBoxes(bytes).map((b) => b.type), ['ftyp', 'moov', 'mdat']);
    assert.equal(String.fromCharCode(...bytes.slice(8, 12)), 'isom');
  });

  test('box sizes add up to the file size', async () => {
    const bytes = await sampleFile({ audio: 'aac' });
    const top = listBoxes(bytes);
    assert.equal(top.reduce((n, b) => n + b.size, 0), bytes.length);
  });

  test('video-only file has one track; with audio it has two', async () => {
    const one = await sampleFile();
    const two = await sampleFile({ audio: 'aac' });
    const moov1 = find(one, ['moov'])!;
    const moov2 = find(two, ['moov'])!;
    assert.equal(listBoxes(one, moov1.start + 8, moov1.start + moov1.size).filter((b) => b.type === 'trak').length, 1);
    assert.equal(listBoxes(two, moov2.start + 8, moov2.start + moov2.size).filter((b) => b.type === 'trak').length, 2);
  });

  test('chunk offsets point at the first byte of each track inside mdat', async () => {
    const bytes = await sampleFile({ audio: 'opus' });
    const mdat = find(bytes, ['mdat'])!;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Find every stco box by scanning for its fourcc (the structure is small and fixed).
    const offsets: number[] = [];
    for (let i = 0; i + 16 < bytes.length; i++) {
      if (bytes[i] === 0x73 && bytes[i + 1] === 0x74 && bytes[i + 2] === 0x63 && bytes[i + 3] === 0x6f) offsets.push(dv.getUint32(i + 12));
    }
    assert.equal(offsets.length, 2);
    assert.equal(offsets[0], mdat.start + 8); // video first
    const videoBytes = Array.from({ length: 30 }, (_, i) => 100 + i).reduce((a, b) => a + b, 0);
    assert.equal(offsets[1], mdat.start + 8 + videoBytes);
    assert.equal(bytes[offsets[0]!], 0); // first video sample is filled with 0
    assert.equal(bytes[offsets[1]!], 200); // first audio sample
  });

  test('declares AAC with an esds box and Opus with a dOps box', async () => {
    const aac = await sampleFile({ audio: 'aac' });
    const opus = await sampleFile({ audio: 'opus' });
    const has = (b: Uint8Array, fourcc: string) => Buffer.from(b).includes(Buffer.from(fourcc));
    assert.ok(has(aac, 'mp4a') && has(aac, 'esds'));
    assert.ok(has(opus, 'Opus') && has(opus, 'dOps'));
    assert.ok(has(aac, 'avcC') && has(aac, 'avc1'));
  });

  test('marks key frames in stss (first frame is always a sync sample)', async () => {
    const bytes = await sampleFile({ frames: 25 });
    const buf = Buffer.from(bytes);
    const at = buf.indexOf('stss');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = dv.getUint32(at + 8);
    assert.equal(count, 3); // frames 1, 11, 21
    assert.deepEqual([dv.getUint32(at + 12), dv.getUint32(at + 16), dv.getUint32(at + 20)], [1, 11, 21]);
  });

  test('rejects out-of-order video timestamps so the caller can re-encode', () => {
    const mux = new Mp4Muxer({ video: { width: 2, height: 2, avcC: AVCC } });
    mux.addVideoSample(new Uint8Array(4), 0, 33333, true);
    mux.addVideoSample(new Uint8Array(4), 66666, 33333, false);
    assert.throws(() => mux.addVideoSample(new Uint8Array(4), 33333, 33333, false), ReorderedFramesError);
  });

  test('refuses to finish without frames, and audio needs an audio track', () => {
    const mux = new Mp4Muxer({ video: { width: 2, height: 2, avcC: AVCC } });
    assert.throws(() => mux.finalize(), /No video frames/);
    assert.throws(() => mux.addAudioSample(new Uint8Array(1), 0, 1), /without an audio track/);
  });

  test('default AAC config encodes AAC-LC at 48kHz stereo as 0x11 0x90', () => {
    assert.deepEqual(Array.from(defaultAsc(48000, 2)), [0x11, 0x90]);
  });
});
