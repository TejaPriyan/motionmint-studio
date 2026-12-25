import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStickerClip, createTextClip } from './project.ts';
import { addOverlayClip } from './timeline.ts';
import { projectWith } from './testkit.ts';

describe('addOverlayClip', () => {
  it('places a clip exactly where asked on the first overlay track', () => {
    const p = projectWith([]);
    const text = createTextClip(2.5, { duration: 2 });
    const { project } = addOverlayClip(p, text);
    const lane = project.tracks.find((t) => t.kind === 'overlay')!;
    assert.equal(lane.clips.length, 1);
    assert.equal(lane.clips[0]!.start, 2.5);
  });

  it('opens a new overlay track instead of sliding away from the playhead', () => {
    let p = projectWith([]);
    p = addOverlayClip(p, createTextClip(1, { duration: 3 })).project;
    const second = createStickerClip('heart', 2, { duration: 2 });
    p = addOverlayClip(p, second).project;
    const lanes = p.tracks.filter((t) => t.kind === 'overlay');
    assert.equal(lanes.length, 2);
    assert.equal(lanes.flatMap((l) => l.clips).find((c) => c.id === second.id)?.start, 2);
    assert.equal(p.tracks[0]!.kind, 'overlay', 'overlay tracks stay on top');
  });

  it('reuses a free lane when the time span does not collide', () => {
    let p = projectWith([]);
    p = addOverlayClip(p, createTextClip(0, { duration: 2 })).project;
    p = addOverlayClip(p, createTextClip(3, { duration: 2 })).project;
    assert.equal(p.tracks.filter((t) => t.kind === 'overlay').length, 1);
  });
});
