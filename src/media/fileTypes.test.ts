import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFile, validateFile } from './fileTypes.ts';

const f = (name: string, type = '', size = 1000) => ({ name, type, size });

describe('file validation', () => {
  test('classifies by MIME type, then by extension', () => {
    assert.equal(classifyFile(f('a.bin', 'image/png')), 'image');
    assert.equal(classifyFile(f('clip.MP4')), 'video');
    assert.equal(classifyFile(f('song.flac')), 'audio');
    assert.equal(classifyFile(f('notes.txt', 'text/plain')), null);
  });

  test('accepts common formats', () => {
    for (const n of ['a.jpg', 'a.png', 'a.webp', 'a.gif', 'v.mp4', 'v.mov', 'v.webm', 's.mp3', 's.wav', 's.m4a', 's.ogg']) {
      assert.equal(validateFile(f(n)).ok, true, n);
    }
  });

  test('rejects unsupported files with a helpful message', () => {
    const r = validateFile(f('movie.mkv'));
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.match(r.message, /movie\.mkv/);
      assert.match(r.message, /MP4/);
    }
    const doc = validateFile(f('report.pdf', 'application/pdf'));
    assert.equal(doc.ok, false);
  });

  test('explains HEIC photos', () => {
    const r = validateFile(f('IMG_0001.HEIC', 'image/heic'));
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.message, /HEIC/);
  });

  test('rejects empty and oversized files, warns on large ones', () => {
    assert.equal(validateFile(f('a.jpg', 'image/jpeg', 0)).ok, false);
    assert.equal(validateFile(f('a.mp4', 'video/mp4', 3 * 1024 ** 3)).ok, false);
    const big = validateFile(f('a.mp4', 'video/mp4', 400 * 1024 ** 2));
    assert.equal(big.ok, true);
    if (big.ok) assert.ok(big.warning);
  });

  test('respects the allowed kinds (e.g. a photo-only template slot)', () => {
    const r = validateFile(f('song.mp3', 'audio/mpeg'), ['image', 'video']);
    assert.equal(r.ok, false);
    assert.equal(validateFile(f('a.jpg', 'image/jpeg'), ['image', 'video']).ok, true);
  });

  test('names the kinds of file correctly in "wrong kind" messages', () => {
    const audioWanted = validateFile(f('beach.jpg', 'image/jpeg'), ['audio']);
    assert.equal(audioWanted.ok, false);
    if (!audioWanted.ok) assert.equal(audioWanted.message, 'beach.jpg is a photo, but this slot needs an audio file.');
    const videoOnly = validateFile(f('take.mp4', 'video/mp4'), ['audio']);
    if (!videoOnly.ok) assert.equal(videoOnly.message, 'take.mp4 is a video, but this slot needs an audio file.');
    const photoOrVideo = validateFile(f('song.mp3', 'audio/mpeg'), ['image', 'video']);
    if (!photoOrVideo.ok) assert.equal(photoOrVideo.message, 'song.mp3 is an audio file, but this slot needs a photo or video.');
  });
});
