import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_CLIP } from './constants.ts';
import { createStickerClip, createTextClip, createVisualClip, findClip, getProjectDuration, normalizeProject } from './project.ts';
import {
  addClip,
  addClipAuto,
  addOverlayClip,
  addTrack,
  closeGaps,
  collectSnapPoints,
  deleteClip,
  duplicateClip,
  fillSlots,
  isContiguous,
  isMagnetic,
  listSlots,
  maxClipDuration,
  moveClip,
  nearestFreeStart,
  nudgeClipOrder,
  replaceClipAsset,
  snapMove,
  snapTime,
  splitClip,
  trimClipEnd,
  trimClipStart,
  mainVideoTrack,
} from './timeline.ts';
import type { AudioClip, VisualClip } from './types.ts';
import { addAudio, addSequence, audioAsset, clipById, imageAsset, projectWith, videoAsset } from './testkit.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

describe('splitting', () => {
  test('splits a video clip at the playhead and keeps the source continuous', () => {
    const { project, ids } = addSequence(projectWith([videoAsset('v1', 10)]), [{ asset: videoAsset('v1', 10) }]);
    const { project: out, rightId } = splitClip(project, ids[0]!, 4);
    assert.ok(rightId);
    const left = clipById(out, ids[0]!) as VisualClip;
    const right = clipById(out, rightId!) as VisualClip;
    near(left.start, 0);
    near(left.duration, 4);
    near(right.start, 4);
    near(right.duration, 6);
    near(right.srcIn, 4);
    assert.notEqual(left.id, right.id);
    near(getProjectDuration(out), 10);
  });

  test('refuses to split too close to either edge', () => {
    const { project, ids } = addSequence(projectWith([imageAsset()]), [{ asset: imageAsset(), duration: 3 }]);
    assert.equal(splitClip(project, ids[0]!, 0.05).rightId, undefined);
    assert.equal(splitClip(project, ids[0]!, 2.95).rightId, undefined);
    assert.equal(splitClip(project, ids[0]!, 5).rightId, undefined);
    assert.equal(splitClip(project, ids[0]!, 1.5).project === project, false);
  });

  test('fades and transitions stay with the half they belong to', () => {
    const { project, ids } = addSequence(projectWith([videoAsset()]), [{ asset: videoAsset() }]);
    const base = clipById(project, ids[0]!) as VisualClip;
    const withFx = { ...project, tracks: project.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === base.id ? { ...base, fadeIn: 1, fadeOut: 2, transitionIn: { type: 'fade' as const, duration: 0.5 } } : c)) })) };
    const { project: out, rightId } = splitClip(withFx, base.id, 5);
    const left = clipById(out, base.id) as VisualClip;
    const right = clipById(out, rightId!) as VisualClip;
    assert.equal(left.fadeIn, 1);
    assert.equal(left.fadeOut, 0);
    assert.equal(right.fadeIn, 0);
    assert.equal(right.fadeOut, 2);
    assert.equal(left.transitionIn.type, 'fade');
    assert.equal(right.transitionIn.type, 'cut');
  });

  test('splitting a text clip keeps both halves editable', () => {
    let p = projectWith([]);
    const clip = createTextClip(1, { text: 'Hello', duration: 4 });
    p = addClipAuto(p, clip).project;
    const { project: out, rightId } = splitClip(p, clip.id, 3);
    assert.equal((clipById(out, rightId!) as { text: string }).text, 'Hello');
    near(clipById(out, clip.id).duration, 2);
  });
});

describe('trimming', () => {
  test('trimming the start of a video moves srcIn and shortens the clip', () => {
    const { project, ids } = addSequence(projectWith([videoAsset()]), [{ asset: videoAsset() }]);
    const out = trimClipStart(project, ids[0]!, 2.5);
    const c = clipById(out, ids[0]!) as VisualClip;
    near(c.start, 2.5);
    near(c.duration, 7.5);
    near(c.srcIn, 2.5);
  });

  test('cannot trim the start back past the beginning of the source', () => {
    const { project, ids } = addSequence(projectWith([videoAsset()]), [{ asset: videoAsset() }]);
    const trimmed = trimClipStart(project, ids[0]!, 3);
    const out = trimClipStart(trimmed, ids[0]!, 0);
    const c = clipById(out, ids[0]!) as VisualClip;
    near(c.start, 0);
    near(c.srcIn, 0);
    near(c.duration, 10);
    const negative = trimClipStart(trimmed, ids[0]!, -5);
    near(clipById(negative, ids[0]!).start, 0);
  });

  test('trim end is limited by the source length and by the next clip', () => {
    const asset = videoAsset('v1', 10);
    const { project, ids } = addSequence(projectWith([asset, imageAsset()]), [{ asset, duration: 4 }, { asset: imageAsset(), duration: 2 }]);
    near(clipById(trimClipEnd(project, ids[0]!, 9), ids[0]!).duration, 4); // blocked by clip 2 at t=4
    const shorter = trimClipEnd(project, ids[0]!, 1);
    near(clipById(shorter, ids[0]!).duration, 1);
    const free = deleteClip(project, ids[1]!);
    near(clipById(trimClipEnd(free, ids[0]!, 99), ids[0]!).duration, 10); // source is 10s
  });

  test('never produces a duration below the minimum', () => {
    const { project, ids } = addSequence(projectWith([imageAsset()]), [{ asset: imageAsset(), duration: 3 }]);
    near(clipById(trimClipEnd(project, ids[0]!, 0), ids[0]!).duration, MIN_CLIP);
    const out = trimClipStart(project, ids[0]!, 100);
    near(clipById(out, ids[0]!).duration, MIN_CLIP);
    assert.ok(clipById(out, ids[0]!).start <= 3 - MIN_CLIP + 1e-9);
  });

  test('maxClipDuration reports the room available', () => {
    const asset = audioAsset('a1', 12);
    const { project, id } = addAudio(projectWith([asset]), asset, 5);
    near(maxClipDuration(project, id), 12);
  });
});

describe('moving, collisions and reordering', () => {
  test('clamps to the project start', () => {
    const { project, ids } = addSequence(projectWith([imageAsset()]), [{ asset: imageAsset(), duration: 2 }]);
    near(clipById(moveClip(project, ids[0]!, -4), ids[0]!).start, 0);
  });

  test('clips on a non-contiguous track never overlap: they land on the nearest free spot', () => {
    let p = projectWith([imageAsset()]);
    const track = p.tracks.find((t) => t.kind === 'overlay')!;
    const a = createTextClip(0, { duration: 2 });
    const b = createTextClip(5, { duration: 2 });
    p = addClip(p, track.id, a).project;
    p = addClip(p, track.id, b).project;
    const out = moveClip(p, b.id, 1); // would overlap a (0-2)
    const moved = clipById(out, b.id);
    near(moved.start, 2);
    const t = out.tracks.find((x) => x.id === track.id)!;
    for (let i = 1; i < t.clips.length; i++) assert.ok(t.clips[i]!.start >= t.clips[i - 1]!.start + t.clips[i - 1]!.duration - 1e-9);
  });

  test('dropping a clip onto a neighbour on a contiguous video track reorders the sequence', () => {
    const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    const out = moveClip(project, ids[0]!, 2.5); // drag A over B's centre
    const order = mainVideoTrack(out)!.clips.map((c) => c.id);
    assert.deepEqual(order, [ids[1], ids[0], ids[2]]);
    assert.ok(isContiguous(mainVideoTrack(out)!));
    near(getProjectDuration(out), 6);
  });

  test('dragging past the last clip moves it to the end without breaking contiguity', () => {
    const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    const out = moveClip(project, ids[0]!, 4.9);
    assert.deepEqual(mainVideoTrack(out)!.clips.map((c) => c.id), [ids[1], ids[2], ids[0]]);
    assert.ok(isContiguous(mainVideoTrack(out)!));
  });

  test('nudgeClipOrder swaps neighbours while preserving the overall span', () => {
    const imgs = [imageAsset('a'), imageAsset('b')];
    const { project, ids } = addSequence(projectWith(imgs), [{ asset: imgs[0]!, duration: 2 }, { asset: imgs[1]!, duration: 3 }]);
    const out = nudgeClipOrder(project, ids[0]!, 1);
    const clips = mainVideoTrack(out)!.clips;
    assert.deepEqual(clips.map((c) => c.id), [ids[1], ids[0]]);
    near(clips[0]!.start, 0);
    near(clips[1]!.start, 3);
    near(getProjectDuration(out), 5);
  });

  test('a long clip can be dragged in front of a short first clip when the pointer is over its front half', () => {
    const imgs = [imageAsset('a'), imageAsset('b')];
    const { project, ids } = addSequence(projectWith(imgs), [{ asset: imgs[0]!, duration: 1 }, { asset: imgs[1]!, duration: 4 }]);
    // the long clip's left edge is dragged to t=0, but the pointer is at 0.3 s, ahead of the middle of the first clip
    const out = moveClip(project, ids[1]!, 0, undefined, { anchor: 0.3 });
    assert.deepEqual(mainVideoTrack(out)!.clips.map((c) => c.id), [ids[1], ids[0]]);
    near(clipById(out, ids[0]!).start, 4);
    // with the pointer past the middle of the first clip it stays where it is
    assert.equal(moveClip(project, ids[1]!, 0, undefined, { anchor: 0.8 }), project);
  });

  test('dragging far past the end appends to the sequence instead of leaving a gap', () => {
    const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    const out = moveClip(project, ids[0]!, 30);
    assert.deepEqual(mainVideoTrack(out)!.clips.map((c) => c.id), [ids[1], ids[2], ids[0]]);
    assert.ok(isContiguous(mainVideoTrack(out)!));
    near(getProjectDuration(out), 6);
  });

  test('a clip on a free layer still lands where it is put, even beyond the others', () => {
    let p = projectWith([imageAsset()]);
    const track = p.tracks.find((t) => t.kind === 'overlay')!;
    const a = createTextClip(0, { duration: 2 });
    const b = createTextClip(2, { duration: 2 });
    p = addClip(addClip(p, track.id, a).project, track.id, b).project;
    near(clipById(moveClip(p, a.id, 30), a.id).start, 30);
  });

  test('a clip can move to another compatible track but not an incompatible one', () => {
    let p = projectWith([imageAsset(), audioAsset()]);
    const overlayId = p.tracks.find((t) => t.kind === 'overlay')!.id;
    const audioId = p.tracks.find((t) => t.kind === 'audio')!.id;
    const text = createTextClip(1, { duration: 2 });
    p = addClip(p, overlayId, text).project;
    const rejected = moveClip(p, text.id, 1, audioId);
    assert.equal(findClip(rejected, text.id)!.track.kind, 'overlay');
    const withVideoTrack = addClipAuto(p, createVisualClip(imageAsset(), 0, { duration: 2 })).project;
    const vClip = mainVideoTrack(withVideoTrack)!.clips[0]!;
    const sameKind = moveClip(withVideoTrack, vClip.id, 0, overlayId);
    assert.equal(findClip(sameKind, vClip.id)!.track.kind, 'video');
  });

  test('nearestFreeStart prefers the closest legal position', () => {
    let p = projectWith([]);
    const track = p.tracks.find((t) => t.kind === 'overlay')!;
    p = addClip(p, track.id, createStickerClip('star', 2, { duration: 2 })).project; // 2-4
    const t = p.tracks.find((x) => x.id === track.id)!;
    near(nearestFreeStart(t, 2.2, 1), 1); // 1-2 is closer than 4-5
    near(nearestFreeStart(t, 3.5, 1), 4);
    near(nearestFreeStart(t, 10, 1), 10);
  });
});

describe('snapping', () => {
  test('snapTime picks the closest point inside the threshold', () => {
    assert.deepEqual(snapTime(2.05, [0, 2, 5], 0.1), { time: 2, snapped: true });
    assert.deepEqual(snapTime(3, [0, 2, 5], 0.1), { time: 3, snapped: false });
  });

  test('snapMove snaps either edge of the moving clip', () => {
    const r1 = snapMove(1.95, 2, [0, 4, 8], 0.1); // end at 3.95 -> 4
    near(r1.time, 2);
    assert.equal(r1.snapped, true);
    const r2 = snapMove(0.05, 2, [0, 4, 8], 0.1);
    near(r2.time, 0);
    assert.equal(snapMove(1, 1, [0, 4], 0.1).snapped, false);
  });

  test('collectSnapPoints includes 0, the playhead and every clip edge but not the excluded clip', () => {
    const imgs = [imageAsset('a'), imageAsset('b')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    assert.deepEqual(collectSnapPoints(project, { playhead: 1.5 }), [0, 1.5, 2, 4]);
    assert.deepEqual(collectSnapPoints(project, { excludeClipId: ids[0]! }), [0, 2, 4]);
  });
});

describe('duplicate, delete and gaps', () => {
  test('duplicate lands right after the original on a free spot', () => {
    const { project, ids } = addSequence(projectWith([imageAsset()]), [{ asset: imageAsset(), duration: 2 }]);
    const { project: out, newId } = duplicateClip(project, ids[0]!);
    near(clipById(out, newId!).start, 2);
    assert.equal(mainVideoTrack(out)!.clips.length, 2);
    assert.notEqual(newId, ids[0]);
  });

  test('on a gap-free main track the copy goes straight after the original and the rest move along', () => {
    const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    const { project: out, newId } = duplicateClip(project, ids[0]!);
    near(clipById(out, newId!).start, 2);
    near(clipById(out, ids[1]!).start, 4);
    near(clipById(out, ids[2]!).start, 6);
    assert.ok(isContiguous(mainVideoTrack(out)!));
    near(getProjectDuration(out), 8);
  });

  test('on a track with gaps a copy skips past a clip that is already in the way', () => {
    const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c'), imageAsset('d')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    const gapped = deleteClip(project, ids[2]!); // a 0-2, b 2-4, gap, d 6-8
    const { project: out, newId } = duplicateClip(gapped, ids[0]!);
    near(clipById(out, newId!).start, 4);
    near(clipById(out, ids[1]!).start, 2);
    near(clipById(out, ids[3]!).start, 6);
  });

  test('ripple delete closes the gap, plain delete leaves it', () => {
    const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    near(clipById(deleteClip(project, ids[1]!), ids[2]!).start, 4);
    near(clipById(deleteClip(project, ids[1]!, { ripple: true }), ids[2]!).start, 2);
  });

  test('closeGaps packs a track from zero', () => {
    const imgs = [imageAsset('a'), imageAsset('b')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    const gapped = deleteClip(project, ids[0]!);
    near(clipById(gapped, ids[1]!).start, 2);
    const out = closeGaps(gapped, mainVideoTrack(gapped)!.id);
    near(clipById(out, ids[1]!).start, 0);
  });

  test('duration follows the latest clip end across all tracks', () => {
    let p = projectWith([audioAsset('a1', 30)]);
    assert.equal(getProjectDuration(p), 0);
    p = addAudio(p, audioAsset('a1', 30), 2).project;
    near(getProjectDuration(p), 32);
  });
});

describe('template slots', () => {
  const slotProject = () => {
    const ph = [imageAsset('ph1'), imageAsset('ph2'), imageAsset('ph3')].map((a) => ({ ...a, placeholder: { style: 'aurora' as const, colors: ['#111', '#222', '#333'] as [string, string, string], seed: 1 } }));
    const { project, ids } = addSequence(projectWith(ph), ph.map((asset) => ({ asset, duration: 2 })));
    const tagged = {
      ...project,
      tracks: project.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c, i) => (c.type === 'image' ? { ...c, slot: { id: `s${i}`, label: `Photo ${i + 1}`, accepts: 'any' as const, filled: false } } : c)),
      })),
    };
    return { project: tagged, ids };
  };

  test('lists slots in play order', () => {
    const { project } = slotProject();
    assert.deepEqual(listSlots(project).map((s) => s.label), ['Photo 1', 'Photo 2', 'Photo 3']);
  });

  test('fillSlots uses assets in order and reports leftovers', () => {
    const { project } = slotProject();
    const mine = [imageAsset('m1'), imageAsset('m2'), imageAsset('m3'), imageAsset('m4')];
    const res = fillSlots({ ...project, assets: [...project.assets, ...mine] }, mine);
    assert.equal(res.filled, 3);
    assert.equal(res.unused, 1);
    const slots = listSlots(res.project);
    assert.deepEqual(slots.map((s) => s.assetId), ['m1', 'm2', 'm3']);
    assert.ok(slots.every((s) => s.filled));
  });

  test('fillSlots with fewer assets than slots leaves the rest as placeholders', () => {
    const { project } = slotProject();
    const mine = [imageAsset('m1')];
    const res = fillSlots({ ...project, assets: [...project.assets, ...mine] }, mine);
    assert.equal(res.filled, 1);
    assert.deepEqual(listSlots(res.project).map((s) => s.filled), [true, false, false]);
    const again = fillSlots(res.project, [imageAsset('m2')]);
    assert.deepEqual(listSlots(again.project).map((s) => s.assetId), ['m1', 'm2', 'ph3']);
  });

  test('replacing a slot with a shorter video shortens it and closes the gap', () => {
    const { project, ids } = slotProject();
    const short = videoAsset('short', 1.2);
    const out = replaceClipAsset({ ...project, assets: [...project.assets, short] }, ids[0]!, short);
    const first = clipById(out, ids[0]!) as VisualClip;
    assert.equal(first.type, 'video');
    near(first.duration, 1.2);
    near(clipById(out, ids[1]!).start, 1.2);
    near(clipById(out, ids[2]!).start, 3.2);
    assert.equal(first.slot?.filled, true);
  });

  test('replacing media on a normal clip keeps timing and resets the source offset', () => {
    const v = videoAsset('v1', 10);
    const { project, ids } = addSequence(projectWith([v, imageAsset()]), [{ asset: v, duration: 4 }]);
    const out = replaceClipAsset(project, ids[0]!, imageAsset());
    const c = clipById(out, ids[0]!) as VisualClip;
    assert.equal(c.type, 'image');
    near(c.duration, 4);
    near(c.srcIn, 0);
  });
});

describe('project loading', () => {
  test('normalizeProject repairs damaged data instead of throwing', () => {
    const raw = {
      id: 'p1',
      name: 42,
      settings: { aspect: 'bogus', resolution: 123, fps: 999 },
      assets: [{ id: 'a', kind: 'image', name: 'x.png' }, { nope: true }],
      tracks: [
        { id: 't1', kind: 'video', clips: [{ type: 'image', assetId: 'a', start: -3, duration: 0, opacity: 9 }, { type: 'image', assetId: 'missing' }, 'junk'] },
        { id: 't2', kind: 'overlay', clips: [{ type: 'text', text: 'hi', start: 1, duration: 2, style: { size: 'huge', color: '#fff' } }] },
      ],
    };
    const p = normalizeProject(raw);
    assert.equal(p.name, 'Untitled project');
    assert.equal(p.settings.aspect, '9:16');
    assert.equal(p.settings.resolution, 1080);
    assert.equal(p.settings.fps, 30);
    assert.equal(p.assets.length, 1);
    const clip = p.tracks[0]!.clips[0] as VisualClip;
    assert.equal(p.tracks[0]!.clips.length, 1);
    assert.equal(clip.start, 0);
    assert.ok(clip.duration >= MIN_CLIP);
    assert.equal(clip.opacity, 1);
    const text = p.tracks[1]!.clips[0] as { style: { size: number; color: string } };
    assert.equal(text.style.size, 84); // invalid type falls back to the default
    assert.equal(text.style.color, '#fff');
  });

  test('normalizeProject always leaves a main video track', () => {
    const p = normalizeProject({ id: 'x', tracks: [] });
    assert.ok(p.tracks.some((t) => t.kind === 'video'));
  });

  test('audio clips survive a normalise round-trip', () => {
    const asset = audioAsset();
    const { project, id } = addAudio(projectWith([asset]), asset, 1);
    const copy = normalizeProject(JSON.parse(JSON.stringify(project)));
    const c = findClip(copy, id)!.clip as AudioClip;
    assert.equal(c.type, 'audio');
    near(c.start, 1);
  });
});

describe('transition neighbours', () => {
  test('adjacentPrevious finds the clip that ends where this one starts', async () => {
    const { adjacentPrevious } = await import('./timeline.ts');
    const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c')];
    const { project, ids } = addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));
    const track = mainVideoTrack(project)!;
    assert.equal(adjacentPrevious(track, clipById(project, ids[1]!))?.id, ids[0]);
    assert.equal(adjacentPrevious(track, clipById(project, ids[0]!)), undefined);
    const gapped = deleteClip(project, ids[1]!); // a 0-2, gap, c 4-6
    assert.equal(adjacentPrevious(mainVideoTrack(gapped)!, clipById(gapped, ids[2]!)), undefined);
  });
});

describe('the main video track closes up after itself', () => {
  const imgs = [imageAsset('a'), imageAsset('b'), imageAsset('c')];
  const three = () => addSequence(projectWith(imgs), imgs.map((asset) => ({ asset, duration: 2 })));

  test('only a gap-free main video track is magnetic', () => {
    const { project, ids } = three();
    assert.equal(isMagnetic(project, ids[1]!), true);
    assert.equal(isMagnetic(deleteClip(project, ids[1]!), ids[2]!), false, 'a gap switches it off');
    const text = createTextClip(0, { duration: 2 });
    const withText = addOverlayClip(project, text).project;
    assert.equal(isMagnetic(withText, text.id), false, 'overlays are free');
    const layered = addTrack(project, 'video');
    const layerClip = createVisualClip(imageAsset('x'), 0, { duration: 2 });
    const withLayer = addClip(layered.project, layered.track.id, layerClip).project;
    assert.equal(mainVideoTrack(withLayer)!.id, project.tracks.find((t) => t.kind === 'video')!.id, 'the original track stays the main one');
    assert.equal(isMagnetic(withLayer, layerClip.id), false, 'a second video layer is free');
    assert.equal(isMagnetic(withLayer, ids[0]!), true);
  });

  test('shortening a clip pulls the later clips left, lengthening pushes them right', () => {
    const { project, ids } = three();
    const shorter = trimClipEnd(project, ids[0]!, 1.5, { ripple: true });
    near(clipById(shorter, ids[0]!).duration, 1.5);
    near(clipById(shorter, ids[1]!).start, 1.5);
    near(clipById(shorter, ids[2]!).start, 3.5);
    assert.ok(isContiguous(mainVideoTrack(shorter)!));
    const longer = trimClipEnd(project, ids[0]!, 5, { ripple: true }); // not blocked by the clip after it
    near(clipById(longer, ids[0]!).duration, 5);
    near(clipById(longer, ids[1]!).start, 5);
    near(clipById(longer, ids[2]!).start, 7);
    assert.ok(isContiguous(mainVideoTrack(longer)!));
  });

  test('a video cannot be stretched past its source, and the clips after it stay put when it is refused', () => {
    const asset = videoAsset('v1', 4);
    const { project, ids } = addSequence(projectWith([asset, imageAsset('b')]), [{ asset, duration: 3 }, { asset: imageAsset('b'), duration: 2 }]);
    const out = trimClipEnd(project, ids[0]!, 99, { ripple: true });
    near(clipById(out, ids[0]!).duration, 4);
    near(clipById(out, ids[1]!).start, 4);
  });

  test('stretching never pushes the project past its maximum length', () => {
    const { project, ids } = addSequence(projectWith([imageAsset('a'), imageAsset('b')]), [{ asset: imageAsset('a'), duration: 3590 }, { asset: imageAsset('b'), duration: 5 }]);
    const out = trimClipEnd(project, ids[0]!, 4000, { ripple: true });
    near(clipById(out, ids[0]!).duration, 3595);
    assert.ok(getProjectDuration(out) <= 3600 + 1e-9);
  });

  test('trimming the start keeps the clip in place, moves its source in-point and pulls the rest left', () => {
    const asset = videoAsset('v1', 10);
    const { project, ids } = addSequence(projectWith([asset, imageAsset('b')]), [{ asset }, { asset: imageAsset('b'), duration: 2 }]);
    const out = trimClipStart(project, ids[0]!, 2.5, { ripple: true });
    const c = clipById(out, ids[0]!) as VisualClip;
    near(c.start, 0);
    near(c.srcIn, 2.5);
    near(c.duration, 7.5);
    near(clipById(out, ids[1]!).start, 7.5);
  });

  test('a start-trim drag gives the same result however many times it is applied', () => {
    const asset = videoAsset('v1', 10);
    const { project, ids } = addSequence(projectWith([asset, imageAsset('b')]), [{ asset }, { asset: imageAsset('b'), duration: 2 }]);
    const origin = clipById(project, ids[0]!);
    let dragged = project;
    for (const edge of [0.5, 1.5, 3, 2]) dragged = trimClipStart(dragged, ids[0]!, edge, { ripple: true, origin });
    const direct = trimClipStart(project, ids[0]!, 2, { ripple: true, origin });
    assert.deepEqual(clipById(dragged, ids[0]!), clipById(direct, ids[0]!));
    near(clipById(dragged, ids[1]!).start, clipById(direct, ids[1]!).start);
    near(clipById(dragged, ids[1]!).start, 8);
  });

  test('a start trim can be dragged back to bring the cut-away moments back, but not before the source begins', () => {
    const asset = videoAsset('v1', 10);
    const { project, ids } = addSequence(projectWith([asset]), [{ asset }]);
    const origin0 = clipById(project, ids[0]!);
    const trimmed = trimClipStart(project, ids[0]!, 4, { ripple: true, origin: origin0 });
    const origin1 = clipById(trimmed, ids[0]!);
    const restored = trimClipStart(trimmed, ids[0]!, -30, { ripple: true, origin: origin1 }); // pointer far to the left
    const c = clipById(restored, ids[0]!) as VisualClip;
    near(c.srcIn, 0);
    near(c.duration, 10);
    near(c.start, 0);
  });

  test('a start trim on a photo shortens it from the front and respects the minimum length', () => {
    const { project, ids } = three();
    const out = trimClipStart(project, ids[1]!, 100, { ripple: true });
    near(clipById(out, ids[1]!).start, 2);
    near(clipById(out, ids[1]!).duration, MIN_CLIP);
    near(clipById(out, ids[2]!).start, 2 + MIN_CLIP);
    const grown = trimClipStart(project, ids[1]!, 1, { ripple: true }); // pull the front edge back: the photo gets longer
    near(clipById(grown, ids[1]!).duration, 3);
    near(clipById(grown, ids[2]!).start, 5);
  });

  test('without the ripple option trims behave as before: neighbours block, nothing moves', () => {
    const { project, ids } = three();
    near(clipById(trimClipEnd(project, ids[0]!, 5), ids[0]!).duration, 2);
    const shorter = trimClipEnd(project, ids[0]!, 1);
    near(clipById(shorter, ids[1]!).start, 2);
  });
});
