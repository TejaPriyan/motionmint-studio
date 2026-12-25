import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { colorToHex, formatDuration, formatTime } from './util.ts';
import { addSequence, imageAsset, projectWith, videoAsset } from './testkit.ts';
import { maxClipDuration } from './timeline.ts';
import { EditorStore } from '../state/editorStore.ts';
import { Mp4Muxer } from '../engine/export/mp4mux.ts';
import { probeMp4HasAudio } from '../media/probe.ts';

describe('formatDuration & colorToHex', () => {
  test('formatDuration never emits :60 when rounding near minute boundaries', () => {
    assert.equal(formatDuration(0), '0s');
    assert.equal(formatDuration(3.24), '3.2s');
    assert.equal(formatDuration(59.4), '59s');
    assert.equal(formatDuration(59.6), '1:00');
    assert.equal(formatDuration(119.6), '2:00');
    assert.equal(formatDuration(125), '2:05');
    assert.equal(formatDuration(NaN), '0s');
  });

  test('formatTime handles non-finite inputs safely', () => {
    assert.equal(formatTime(NaN), '0:00.0');
    assert.equal(formatTime(65.2), '1:05.2');
    assert.equal(formatTime(3661.5), '1:01:01.5');
  });

  test('colorToHex parses hex, shorthand hex, rgb and rgba values', () => {
    assert.equal(colorToHex('#4DE3C1'), '#4de3c1');
    assert.equal(colorToHex('#abc'), '#aabbcc');
    assert.equal(colorToHex('rgba(0,0,0,0.55)'), '#000000');
    assert.equal(colorToHex('rgb(255, 128, 0)'), '#ff8000');
    assert.equal(colorToHex('invalid', '#123456'), '#123456');
  });
});

describe('regression fixes', () => {
  test('maxClipDuration allows growing clips on a magnetic video track', () => {
    const v = videoAsset('v1', 10);
    const img = imageAsset('i1');
    const { project, ids } = addSequence(projectWith([v, img]), [
      { asset: v, duration: 3 },
      { asset: img, duration: 2 },
    ]);
    // Clip 0 is on the magnetic main video track and backed by a 10s video: can grow to 10s.
    assert.equal(maxClipDuration(project, ids[0]!), 10);
    // Clip 1 is an image on the magnetic track: not limited to its current 2s duration.
    assert.ok(maxClipDuration(project, ids[1]!) > 100);
  });

  test('EditorStore.cancelGesture does not fire projectListeners when nothing changed', () => {
    const store = new EditorStore(projectWith([]));
    let projectEvents = 0;
    store.subscribeProject(() => projectEvents++);
    store.beginGesture();
    store.cancelGesture();
    assert.equal(projectEvents, 0);
    assert.equal(store.isDirty(), false);
  });

  test('probeMp4HasAudio distinguishes silent MP4s from MP4s with audio', async () => {
    const avcC = new Uint8Array([1, 0x42, 0xe0, 0x1e, 0xff, 0xe1, 0, 2, 0x67, 0x42, 1, 0, 2, 0x68, 0xce]);
    const silentMux = new Mp4Muxer({ video: { width: 320, height: 180, avcC } });
    silentMux.addVideoSample(new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), 0, 33333, true);
    const silentMp4 = silentMux.finalize();
    assert.equal(await probeMp4HasAudio(silentMp4), false);

    const audioMux = new Mp4Muxer({
      video: { width: 320, height: 180, avcC },
      audio: { codec: 'aac', channels: 2, sampleRate: 48000 },
    });
    audioMux.addVideoSample(new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), 0, 33333, true);
    audioMux.addAudioSample(new Uint8Array([0x21, 0x00, 0x49, 0x90]), 0, 21333);
    const audioMp4 = audioMux.finalize();
    assert.equal(await probeMp4HasAudio(audioMp4), true);

    assert.equal(await probeMp4HasAudio(new Blob(['not an mp4'])), null);
  });
});
