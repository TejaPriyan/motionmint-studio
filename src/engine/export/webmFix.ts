/**
 * Browser MediaRecorder writes WebM files without a Duration element, so many
 * players report "unknown length" and cannot seek. This inserts the missing
 * Duration into the Segment Info element so the file is complete.
 *
 * It is deliberately conservative: anything it does not fully understand
 * (an existing Duration, a SeekHead whose offsets would shift, odd sizes)
 * leaves the file untouched rather than risking a corrupt one.
 */

const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_SEEKHEAD = 0x114d9b74;
const ID_INFO = 0x1549a966;
const ID_DURATION = 0x4489;

interface Vint {
  value: number;
  length: number;
  unknown: boolean;
}

function readId(b: Uint8Array, p: number): { id: number; length: number } | null {
  const first = b[p];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 4 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 4 || p + length > b.length) return null;
  let id = 0;
  for (let i = 0; i < length; i++) id = id * 256 + b[p + i]!;
  return { id, length };
}

function readSize(b: Uint8Array, p: number): Vint | null {
  const first = b[p];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || p + length > b.length) return null;
  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const byte = b[p + i]!;
    if (byte !== 0xff) allOnes = false;
    value = value * 256 + byte;
  }
  return { value, length, unknown: allOnes };
}

/** Encodes a size in exactly `length` bytes, or null when it does not fit (all-ones means "unknown"). */
function writeSize(value: number, length: number): Uint8Array | null {
  if (value > Math.pow(2, 7 * length) - 2) return null;
  const out = new Uint8Array(length);
  let v = value;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] = out[0]! | (0x80 >> (length - 1));
  return out;
}

/** Returns a new blob with a Duration element, or the original blob if nothing needed fixing / could be fixed. */
export async function fixWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const fixed = insertDuration(bytes, durationMs);
  return fixed ? new Blob([fixed as BlobPart], { type: blob.type || 'video/webm' }) : blob;
}

/** Pure byte-level implementation (unit tested). Returns null when the file should be left as it is. */
export function insertDuration(bytes: Uint8Array, durationMs: number): Uint8Array | null {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
  // EBML header
  const headId = readId(bytes, 0);
  if (!headId || headId.id !== ID_EBML) return null;
  const headSize = readSize(bytes, headId.length);
  if (!headSize || headSize.unknown) return null;
  const segStart = headId.length + headSize.length + headSize.value;
  // Segment
  const segId = readId(bytes, segStart);
  if (!segId || segId.id !== ID_SEGMENT) return null;
  const segSizePos = segStart + segId.length;
  const segSize = readSize(bytes, segSizePos);
  if (!segSize) return null;
  const segBodyStart = segSizePos + segSize.length;

  // Walk the Segment's first children until Info (it is always among the first elements).
  let p = segBodyStart;
  const limit = Math.min(bytes.length, segBodyStart + 4096);
  while (p < limit) {
    const id = readId(bytes, p);
    if (!id) return null;
    if (id.id === ID_SEEKHEAD) return null; // offsets would shift; leave the file alone
    const size = readSize(bytes, p + id.length);
    if (!size || size.unknown) return null;
    const infoSizePos = p + id.length;
    const bodyStart = infoSizePos + size.length;
    if (id.id !== ID_INFO) {
      p = bodyStart + size.value;
      continue;
    }
    if (bodyStart + size.value > bytes.length) return null;
    // Already has a Duration? then there is nothing to fix.
    let q = bodyStart;
    while (q < bodyStart + size.value) {
      const cid = readId(bytes, q);
      const csz = cid && readSize(bytes, q + cid.length);
      if (!cid || !csz) return null;
      if (cid.id === ID_DURATION) return null;
      q += cid.length + csz.length + csz.value;
    }
    // Duration: ID 0x4489, size 8, float64 (milliseconds, TimecodeScale defaults to 1 ms).
    const dur = new Uint8Array(11);
    dur[0] = 0x44;
    dur[1] = 0x89;
    dur[2] = 0x88;
    new DataView(dur.buffer).setFloat64(3, durationMs);

    const newInfoSize = writeSize(size.value + dur.length, 8)!;
    const delta = newInfoSize.length - size.length + dur.length;
    let newSegSize: Uint8Array | null = null;
    if (!segSize.unknown) {
      newSegSize = writeSize(segSize.value + delta, segSize.length);
      if (!newSegSize) return null;
    }

    const out = new Uint8Array(bytes.length + delta);
    let o = 0;
    const put = (src: Uint8Array) => {
      out.set(src, o);
      o += src.length;
    };
    put(bytes.subarray(0, segSizePos));
    put(newSegSize ?? bytes.subarray(segSizePos, segBodyStart));
    put(bytes.subarray(segBodyStart, infoSizePos));
    put(newInfoSize);
    put(bytes.subarray(bodyStart, bodyStart + size.value));
    put(dur);
    put(bytes.subarray(bodyStart + size.value));
    return out;
  }
  return null;
}
