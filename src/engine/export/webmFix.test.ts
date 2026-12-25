import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { insertDuration } from './webmFix.ts';

const concat = (...parts: number[][]): number[] => parts.flat();
const size1 = (n: number) => [0x80 | n]; // 1-byte size (n < 127)
const UNKNOWN8 = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];

function el(id: number[], body: number[]): number[] {
  return concat(id, size1(body.length), body);
}

const EBML = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], [0x77, 0x65, 0x62, 0x6d])); // DocType "webm"
const TIMECODE_SCALE = el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]);
const MUXING_APP = el([0x4d, 0x80], [0x61, 0x62]);
const INFO = el([0x15, 0x49, 0xa9, 0x66], concat(TIMECODE_SCALE, MUXING_APP));
const TRACKS = el([0x16, 0x54, 0xae, 0x6b], [0xae, 0x82, 0xd7, 0x81]);
const CLUSTER = el([0x1f, 0x43, 0xb6, 0x75], [0xe7, 0x81, 0x00]);

function segment(children: number[], unknownSize: boolean): number[] {
  const id = [0x18, 0x53, 0x80, 0x67];
  return unknownSize ? concat(id, UNKNOWN8, children) : concat(id, size1(children.length), children);
}

/** Finds an element by id inside [start, end) and returns where its body lives. */
function find(bytes: Uint8Array, id: number[], start: number, end: number): { body: number; size: number } | null {
  let p = start;
  while (p < end) {
    const idLen = bytes[p]! >= 0x80 ? 1 : bytes[p]! >= 0x40 ? 2 : bytes[p]! >= 0x20 ? 3 : 4;
    const sizeFirst = bytes[p + idLen]!;
    let sizeLen = 1;
    while (sizeLen <= 8 && !(sizeFirst & (0x80 >> (sizeLen - 1)))) sizeLen++;
    let size = sizeFirst & (0xff >> sizeLen);
    for (let i = 1; i < sizeLen; i++) size = size * 256 + bytes[p + idLen + i]!;
    const body = p + idLen + sizeLen;
    if (id.every((b, i) => bytes[p + i] === b)) return { body, size };
    p = body + size;
  }
  return null;
}

describe('insertDuration', () => {
  it('adds a Duration element to an unknown-size Segment (as MediaRecorder writes it)', () => {
    const file = Uint8Array.from(concat(EBML, segment(concat(INFO, TRACKS, CLUSTER), true)));
    const out = insertDuration(file, 2500);
    assert.ok(out);
    assert.equal(out.length, file.length + 7 + 11); // Info size field grows from 1 to 8 bytes, plus the 11-byte Duration
    const segBody = EBML.length + 4 + 8;
    const info = find(out, [0x15, 0x49, 0xa9, 0x66], segBody, out.length)!;
    assert.ok(info);
    const duration = find(out, [0x44, 0x89], info.body, info.body + info.size)!;
    assert.ok(duration, 'Duration element exists inside Info');
    assert.equal(duration.size, 8);
    assert.equal(new DataView(out.buffer, out.byteOffset + duration.body, 8).getFloat64(0), 2500);
    // everything after Info is untouched
    const tracks = find(out, [0x16, 0x54, 0xae, 0x6b], info.body + info.size, out.length);
    assert.ok(tracks);
    assert.ok(find(out, [0x1f, 0x43, 0xb6, 0x75], info.body + info.size, out.length));
  });

  it('updates the size of a known-size Segment so the file stays consistent', () => {
    const file = Uint8Array.from(concat(EBML, segment(concat(INFO, TRACKS, CLUSTER), false)));
    const out = insertDuration(file, 1000);
    assert.ok(out);
    const segHeader = EBML.length;
    const declared = out[segHeader + 4]! & 0x7f;
    assert.equal(declared, out.length - (segHeader + 5), 'segment size covers the whole body');
  });

  it('leaves a file that already has a Duration alone', () => {
    const withDuration = el([0x15, 0x49, 0xa9, 0x66], concat(TIMECODE_SCALE, [0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0]));
    const file = Uint8Array.from(concat(EBML, segment(concat(withDuration, TRACKS), true)));
    assert.equal(insertDuration(file, 2500), null);
  });

  it('leaves files with a SeekHead alone, because its offsets would shift', () => {
    const seekHead = el([0x11, 0x4d, 0x9b, 0x74], [0x4d, 0xbb, 0x82, 0x53, 0xab]);
    const file = Uint8Array.from(concat(EBML, segment(concat(seekHead, INFO, TRACKS), true)));
    assert.equal(insertDuration(file, 2500), null);
  });

  it('rejects data that is not WebM and invalid durations', () => {
    assert.equal(insertDuration(new Uint8Array([1, 2, 3, 4, 5]), 1000), null);
    assert.equal(insertDuration(new Uint8Array(0), 1000), null);
    const file = Uint8Array.from(concat(EBML, segment(concat(INFO, TRACKS), true)));
    assert.equal(insertDuration(file, 0), null);
    assert.equal(insertDuration(file, Number.NaN), null);
  });
});
