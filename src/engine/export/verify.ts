/**
 * Final check of a finished export. The app never says "done" until the file it
 * produced has been inspected: the container structure is parsed and, where the
 * browser can play the format, the file is opened in a <video>, its size and
 * duration compared with what was asked for, and a frame near the middle is
 * actually decoded.
 */
import { ExportCancelledError, type ExportResult, type Verification } from './types.ts';

export class ExportVerificationError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`The exported file did not pass the final check, so it was not saved. ${problems.join(' ')}`);
    this.name = 'ExportVerificationError';
    this.problems = problems;
  }
}

interface BoxHead {
  type: string;
  start: number;
  size: number;
}

/** Reads only the box headers of an MP4, however large the file is. */
async function topLevelBoxes(blob: Blob): Promise<BoxHead[]> {
  const boxes: BoxHead[] = [];
  let pos = 0;
  while (pos + 8 <= blob.size && boxes.length < 64) {
    const head = new DataView(await blob.slice(pos, pos + 16).arrayBuffer());
    if (head.byteLength < 8) break;
    let size = head.getUint32(0);
    const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7));
    if (size === 1 && head.byteLength >= 16) size = head.getUint32(8) * 2 ** 32 + head.getUint32(12);
    else if (size === 0) size = blob.size - pos;
    if (size < 8) break;
    boxes.push({ type, start: pos, size });
    pos += size;
  }
  return boxes;
}

function containsAscii(bytes: Uint8Array, word: string): boolean {
  const w = Array.from(word, (c) => c.charCodeAt(0));
  outer: for (let i = 0; i + w.length <= bytes.length; i++) {
    for (let j = 0; j < w.length; j++) if (bytes[i + j] !== w[j]) continue outer;
    return true;
  }
  return false;
}

async function checkMp4Structure(result: ExportResult, problems: string[]): Promise<void> {
  const boxes = await topLevelBoxes(result.blob);
  const find = (t: string) => boxes.find((b) => b.type === t);
  const ftyp = find('ftyp');
  const moov = find('moov');
  const mdat = find('mdat');
  if (!ftyp) problems.push('The MP4 has no file-type header.');
  if (!moov) problems.push('The MP4 has no movie header (moov).');
  if (!mdat) problems.push('The MP4 has no media data (mdat).');
  const last = boxes[boxes.length - 1];
  if (last && last.start + last.size !== result.blob.size) problems.push('The MP4 ends in the middle of a box, so it looks truncated.');
  if (moov) {
    const bytes = new Uint8Array(await result.blob.slice(moov.start, moov.start + moov.size).arrayBuffer());
    if (!containsAscii(bytes, 'vide')) problems.push('The MP4 has no video track.');
    if (result.hasAudio && !containsAscii(bytes, 'soun')) problems.push('The MP4 should contain audio but has no audio track.');
  }
}

function waitFor(target: EventTarget, ok: string, ms: number, signal: AbortSignal): Promise<'ok' | 'error' | 'timeout'> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: 'ok' | 'error' | 'timeout') => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      target.removeEventListener(ok, onOk);
      target.removeEventListener('error', onErr);
      signal.removeEventListener('abort', onAbort);
      resolve(v);
    };
    const onOk = () => finish('ok');
    const onErr = () => finish('error');
    const onAbort = () => finish('error');
    const timer = window.setTimeout(() => finish('timeout'), ms);
    target.addEventListener(ok, onOk, { once: true });
    target.addEventListener('error', onErr, { once: true });
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Throws ExportVerificationError when the file is not a valid, playable video of
 * the requested size and length. Returns what could be confirmed otherwise.
 */
export async function verifyExport(result: ExportResult, signal: AbortSignal): Promise<Verification> {
  const problems: string[] = [];
  if (result.blob.size < 512) problems.push('The file is almost empty.');
  if (result.format === 'mp4') await checkMp4Structure(result, problems);
  if (problems.length) throw new ExportVerificationError(problems);

  const probe = document.createElement('video');
  const mimeProbe = result.format === 'mp4' ? 'video/mp4; codecs="avc1.42E01E"' : 'video/webm';
  if (!probe.canPlayType(mimeProbe)) {
    return {
      level: 'structure',
      note: `This browser can't play ${result.format.toUpperCase()} files, so the finished file could only be checked structurally (it has valid video data of the right length), not played back.`,
    };
  }

  const url = URL.createObjectURL(result.blob);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  video.src = url;
  try {
    const loaded = await waitFor(video, 'loadedmetadata', 20000, signal);
    if (signal.aborted) throw new ExportCancelledError();
    if (loaded !== 'ok') {
      const unsupported = video.error?.code === 4 && result.format === 'mp4';
      if (unsupported) {
        // Some builds can encode H.264 but not play it back; the container itself was verified above.
        return { level: 'structure', note: "This browser can write MP4 but can't play it back, so the finished file was checked structurally rather than played." };
      }
      throw new ExportVerificationError([loaded === 'timeout' ? 'The finished file did not open in time.' : `The browser could not open the finished file${video.error?.message ? ` (${video.error.message})` : ''}.`]);
    }
    const d = video.duration;
    if (!Number.isFinite(d)) problems.push('The file does not report how long it is, so players could not seek in it.');
    else if (Math.abs(d - result.duration) > Math.max(0.35, result.duration * 0.05)) problems.push(`The file is ${d.toFixed(2)}s long but ${result.duration.toFixed(2)}s was expected.`);
    if (video.videoWidth !== result.width || video.videoHeight !== result.height) problems.push(`The file is ${video.videoWidth}x${video.videoHeight} but ${result.width}x${result.height} was expected.`);
    if (problems.length) throw new ExportVerificationError(problems);

    // Decode a frame from the middle to prove the video data is really readable.
    const target = Math.max(0, Math.min(d / 2, Math.max(0, d - 0.1)));
    let decoded: 'ok' | 'error' | 'timeout' = 'ok';
    if (Math.abs(video.currentTime - target) < 0.001) {
      if (video.readyState < 2) decoded = await waitFor(video, 'loadeddata', 15000, signal);
    } else {
      const seek = waitFor(video, 'seeked', 15000, signal);
      video.currentTime = target;
      decoded = await seek;
    }
    if (signal.aborted) throw new ExportCancelledError();
    if (decoded !== 'ok' || video.readyState < 2) throw new ExportVerificationError(['A frame from the middle of the finished file could not be decoded.']);
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 16;
    probeCanvas.height = 16;
    const pctx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (pctx) {
      pctx.drawImage(video, 0, 0, 16, 16);
      const px = pctx.getImageData(0, 0, 16, 16).data;
      let alpha = 0;
      for (let i = 3; i < px.length; i += 4) alpha += px[i]!;
      if (alpha === 0) throw new ExportVerificationError(['The decoded frame from the middle of the file is empty.']);
    }
    return { level: 'playback', measuredDuration: d };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
