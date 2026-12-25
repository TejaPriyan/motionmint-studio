import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { animationState, buildFilter, clipGain, motionState, transitionState, visualFrame } from './effects.ts';
import { outputSize } from './constants.ts';
import { defaultAdjust } from './project.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

describe('output size', () => {
  test('aspect ratios resolve to even pixel sizes', () => {
    assert.deepEqual(outputSize('9:16', 1080), { width: 1080, height: 1920 });
    assert.deepEqual(outputSize('16:9', 1080), { width: 1920, height: 1080 });
    assert.deepEqual(outputSize('1:1', 720), { width: 720, height: 720 });
    assert.deepEqual(outputSize('4:5', 1080), { width: 1080, height: 1350 });
    assert.deepEqual(outputSize('3:4', 1080), { width: 1080, height: 1440 });
    assert.deepEqual(outputSize('9:16', 480), { width: 480, height: 854 });
    for (const a of ['9:16', '16:9', '1:1', '4:5', '3:4'] as const) {
      const s = outputSize(a, 721);
      assert.equal(s.width % 2, 0);
      assert.equal(s.height % 2, 0);
    }
  });
});

describe('filters', () => {
  test('neutral clips produce no filter', () => {
    assert.equal(buildFilter({ adjust: defaultAdjust(), filter: 'none' }, 1080), 'none');
  });
  test('adjustments map onto CSS filter functions', () => {
    const f = buildFilter({ adjust: { brightness: 20, contrast: -10, saturation: 50, blur: 4 }, filter: 'none' }, 1080);
    assert.match(f, /brightness\(1\.200\)/);
    assert.match(f, /contrast\(0\.900\)/);
    assert.match(f, /saturate\(1\.500\)/);
    assert.match(f, /blur\(4\.00px\)/);
  });
  test('blur scales with output resolution so preview matches export', () => {
    assert.match(buildFilter({ adjust: { ...defaultAdjust(), blur: 10 }, filter: 'none' }, 540), /blur\(5\.00px\)/);
    assert.match(buildFilter({ adjust: { ...defaultAdjust(), blur: 10 }, filter: 'none' }, 2160), /blur\(20\.00px\)/);
  });
  test('presets are included and unknown presets are ignored', () => {
    assert.match(buildFilter({ adjust: defaultAdjust(), filter: 'mono' }, 1080), /grayscale/);
    assert.equal(buildFilter({ adjust: defaultAdjust(), filter: 'does-not-exist' }, 1080), 'none');
  });
});

describe('frame geometry', () => {
  const clip = (fit: 'fit' | 'fill', scale = 1, x = 0, y = 0) => ({ fit, transform: { x, y, scale, rotation: 0 } });
  test('fit letterboxes inside the canvas', () => {
    const f = visualFrame(clip('fit'), 1920, 1080, 1080, 1920); // landscape media on a portrait canvas
    near(f.w, 1080);
    near(f.h, 607.5);
    near(f.cx, 540);
    near(f.cy, 960);
    near(f.drawW, f.w);
  });
  test('fill covers the canvas and the frame keeps the canvas aspect', () => {
    const f = visualFrame(clip('fill'), 1920, 1080, 1080, 1920);
    near(f.w, 1080);
    near(f.h, 1920);
    near(f.drawH, 1920);
    assert.ok(f.drawW > 1080);
  });
  test('scale and position move the frame, not the canvas', () => {
    const f = visualFrame(clip('fill', 0.5, 0.25, -0.1), 1000, 1000, 1000, 2000);
    near(f.w, 500);
    near(f.h, 1000);
    near(f.cx, 750);
    near(f.cy, 800);
  });
});

describe('motion', () => {
  test('zoom in grows, zoom out shrinks, none is static', () => {
    assert.ok(motionState('zoom-in', 1).scale > motionState('zoom-in', 0).scale);
    assert.ok(motionState('zoom-out', 1).scale < motionState('zoom-out', 0).scale);
    assert.deepEqual(motionState('none', 0.7), { scale: 1, dx: 0, dy: 0 });
  });
  test('pans always keep the edges covered', () => {
    for (const m of ['pan-left', 'pan-right'] as const) {
      for (const p of [0, 0.5, 1]) {
        const s = motionState(m, p);
        assert.ok(Math.abs(s.dx) <= (s.scale - 1) / 2 + 1e-9);
      }
    }
  });
  test('progress is clamped', () => {
    near(motionState('zoom-in', 5).scale, motionState('zoom-in', 1).scale);
    near(motionState('zoom-in', -1).scale, 1);
  });
});

describe('transitions', () => {
  test('cut and completed transitions are neutral', () => {
    assert.equal(transitionState('cut', 0.3, true).clipAlpha, 1);
    assert.equal(transitionState('dissolve', 1, true).underlay, false);
  });
  test('dissolve cross-fades over the previous frame', () => {
    const a = transitionState('dissolve', 0.5, true);
    assert.equal(a.underlay, true);
    near(a.clipAlpha, 0.5);
    assert.ok(transitionState('dissolve', 0.1, true).clipAlpha < transitionState('dissolve', 0.9, true).clipAlpha);
  });
  test('fade dips through the background', () => {
    const early = transitionState('fade', 0.25, true);
    assert.equal(early.underlay, true);
    near(early.underlayAlpha, 0.5);
    assert.equal(early.clipAlpha, 0);
    const late = transitionState('fade', 0.75, true);
    assert.equal(late.underlay, false);
    near(late.clipAlpha, 0.5);
  });
  test('without a previous clip, effects reveal over the background', () => {
    const s = transitionState('fade', 0.5, false);
    assert.equal(s.underlay, false);
    assert.ok(s.clipAlpha > 0 && s.clipAlpha < 1);
    assert.equal(transitionState('dissolve', 0.5, false).underlay, false);
  });
  test('slides push the old clip out as the new one comes in', () => {
    const s = transitionState('slide-left', 0.5, true);
    near(s.clipDx, 0.5);
    near(s.underlayDx, -0.5);
    const r = transitionState('slide-right', 0.5, true);
    near(r.clipDx, -0.5);
    near(transitionState('slide-up', 0.5, true).clipDy, 0.5);
  });
  test('wipe progresses from 0 to 1 and zoom settles to scale 1', () => {
    assert.ok((transitionState('wipe', 0.2, true).wipe ?? -1) < (transitionState('wipe', 0.8, true).wipe ?? -1));
    assert.ok(transitionState('zoom', 0.1, true).clipScale > transitionState('zoom', 0.9, true).clipScale);
    near(transitionState('zoom', 0.9999, true).clipScale, 1, 0.01);
  });
});

describe('text and sticker animations', () => {
  const none = { type: 'none' as const, duration: 0.5 };
  test('no animation = fully visible all the time', () => {
    const s = animationState(3, 1.5, none, none);
    assert.deepEqual(s, { alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1 });
  });
  test('fade in starts invisible and ends opaque', () => {
    const fade = { type: 'fade' as const, duration: 1 };
    near(animationState(4, 0, fade, none).alpha, 0);
    near(animationState(4, 1, fade, none).alpha, 1);
    near(animationState(4, 2, fade, none).alpha, 1);
  });
  test('fade out ends invisible', () => {
    const fade = { type: 'fade' as const, duration: 1 };
    near(animationState(4, 4, none, fade).alpha, 0);
    near(animationState(4, 3, none, fade).alpha, 1);
  });
  test('slide-up enters from below and settles at its position', () => {
    const slide = { type: 'slide-up' as const, duration: 1 };
    assert.ok(animationState(4, 0, slide, none).dy > 0);
    near(animationState(4, 1, slide, none).dy, 0);
  });
  test('pop overshoots then settles to scale 1', () => {
    const pop = { type: 'pop' as const, duration: 1 };
    near(animationState(4, 0, pop, none).scale, 0);
    near(animationState(4, 1, pop, none).scale, 1);
    const peak = Math.max(...[0.5, 0.6, 0.7, 0.8].map((t) => animationState(4, t, pop, none).scale));
    assert.ok(peak > 1);
  });
  test('typewriter reveals text progressively', () => {
    const tw = { type: 'typewriter' as const, duration: 2 };
    near(animationState(5, 0, tw, none).reveal, 0);
    near(animationState(5, 1, tw, none).reveal, 0.5);
    near(animationState(5, 3, tw, none).reveal, 1);
  });
  test('entrance and exit share a short clip without overlapping', () => {
    const fade = { type: 'fade' as const, duration: 2 };
    const mid = animationState(1, 0.5, fade, fade);
    assert.ok(mid.alpha > 0.95);
  });
});

describe('audio gain', () => {
  const base = { volume: 1, muted: false, fadeIn: 0, fadeOut: 0, duration: 10 };
  test('mute wins over everything', () => {
    assert.equal(clipGain({ ...base, muted: true }, 5), 0);
  });
  test('volume scales the gain', () => {
    near(clipGain({ ...base, volume: 0.5 }, 5), 0.5);
    near(clipGain({ ...base, volume: 2 }, 5), 2);
  });
  test('fade in and fade out ramp linearly', () => {
    const c = { ...base, fadeIn: 2, fadeOut: 4 };
    near(clipGain(c, 0), 0);
    near(clipGain(c, 1), 0.5);
    near(clipGain(c, 2), 1);
    near(clipGain(c, 8), 0.5);
    near(clipGain(c, 10), 0);
  });
});
