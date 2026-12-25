import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, TEMPLATE_CATEGORIES, buildTemplateProject, getTemplate, templateDuration } from './templates.ts';
import { getProjectDuration, normalizeProject } from './project.ts';
import { fillSlots, listSlots, replaceClipAsset } from './timeline.ts';
import { getAspect } from './constants.ts';
import { isVisualClip, type VisualClip } from './types.ts';
import { imageAsset, videoAsset } from './testkit.ts';
import { TEXT_PRESETS, FILTERS } from './presets.ts';
import { STICKERS } from './stickers.ts';

describe('template catalogue', () => {
  test('ships at least 12 templates with unique ids and every category covered', () => {
    assert.ok(TEMPLATES.length >= 12);
    assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
    for (const cat of TEMPLATE_CATEGORIES) assert.ok(TEMPLATES.some((t) => t.category === cat), `no template in ${cat}`);
  });

  test('includes the suggested starter templates', () => {
    for (const id of ['travel-postcard', 'daily-recap', 'product-reveal', 'photo-beat', 'film-diary', 'wedding-moments', 'fit-check', 'recipe-reel', 'event-countdown', 'before-after', 'quote-in-motion', 'cinematic-collage']) {
      assert.ok(getTemplate(id), `${id} missing`);
    }
  });

  test('uses only known presets, filters and stickers', () => {
    const presets = new Set(TEXT_PRESETS.map((p) => p.id));
    const filters = new Set(FILTERS.map((f) => f.id));
    const stickers = new Set(STICKERS.map((s) => s.id));
    for (const t of TEMPLATES) {
      for (const x of t.texts) assert.ok(presets.has(x.preset), `${t.id}: preset ${x.preset}`);
      for (const s of t.stickers ?? []) assert.ok(stickers.has(s.id), `${t.id}: sticker ${s.id}`);
      if (t.filter) assert.ok(filters.has(t.filter), `${t.id}: filter ${t.filter}`);
      for (const s of t.slots) if (s.filter) assert.ok(filters.has(s.filter), `${t.id}: slot filter ${s.filter}`);
    }
  });
});

describe('buildTemplateProject', () => {
  for (const def of TEMPLATES) {
    test(`${def.name}: builds a valid, editable project`, () => {
      const p = buildTemplateProject(def);
      assert.equal(p.templateId, def.id);
      assert.equal(p.settings.aspect, def.aspect);
      getAspect(p.settings.aspect);
      assert.equal(p.name, def.name);

      // One slot clip per slot definition, all still placeholders.
      const slots = listSlots(p);
      assert.equal(slots.length, def.slots.length);
      assert.ok(slots.every((s) => !s.filled));

      // Real tracks and clips (not flattened): text clips carry the placeholder text.
      const textClips = p.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'text');
      assert.equal(textClips.length, def.texts.length);
      assert.deepEqual(textClips.map((c) => (c as { text: string }).text).sort(), def.texts.map((t) => t.text).sort());
      assert.equal(p.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'sticker').length, (def.stickers ?? []).length);

      // Timing: the project is exactly as long as the template says.
      assert.ok(Math.abs(getProjectDuration(p) - templateDuration(def)) < 1e-6);
      assert.ok(templateDuration(def) >= 5);

      // Tracks never contain overlapping clips and reference real assets.
      const assetIds = new Set(p.assets.map((a) => a.id));
      for (const track of p.tracks) {
        const cs = [...track.clips].sort((a, b) => a.start - b.start);
        for (let i = 0; i < cs.length; i++) {
          assert.ok(cs[i]!.duration > 0 && cs[i]!.start >= 0);
          if (i > 0) assert.ok(cs[i]!.start >= cs[i - 1]!.start + cs[i - 1]!.duration - 1e-6, `${def.id}: overlap on ${track.name}`);
          const c = cs[i]!;
          if (isVisualClip(c)) assert.ok(assetIds.has(c.assetId));
        }
      }
      // Survives the same sanitising pass used when reopening saved projects.
      const reloaded = normalizeProject(JSON.parse(JSON.stringify(p)));
      assert.equal(listSlots(reloaded).length, slots.length);
      assert.equal(getProjectDuration(reloaded), getProjectDuration(p));
    });
  }

  test('main-track slots are contiguous and the first has no transition', () => {
    const p = buildTemplateProject(getTemplate('daily-recap')!);
    const main = p.tracks.filter((t) => t.kind === 'video').at(-1)!;
    assert.equal(main.clips.length, 5);
    main.clips.forEach((c, i) => {
      assert.ok(Math.abs(c.start - i * 2.6) < 1e-6);
    });
    assert.equal((main.clips[0] as VisualClip).transitionIn.type, 'cut');
    assert.equal((main.clips[1] as VisualClip).transitionIn.type, 'slide-left');
  });

  test('layered templates create extra video tracks above the main one', () => {
    const p = buildTemplateProject(getTemplate('cinematic-collage')!);
    const kinds = p.tracks.map((t) => t.kind);
    assert.equal(kinds.filter((k) => k === 'video').length, 4);
    assert.equal(kinds[0], 'overlay');
    assert.equal(kinds[kinds.length - 1], 'audio');
    const main = p.tracks.filter((t) => t.kind === 'video').at(-1)!;
    assert.equal(main.clips.length, 1);
    assert.ok(p.tracks.filter((t) => t.kind === 'video').slice(0, -1).every((t) => t.clips.length === 1));
  });

  test('overlapping titles and stickers are spread over lanes instead of colliding', () => {
    const p = buildTemplateProject(getTemplate('event-countdown')!);
    assert.ok(p.tracks.filter((t) => t.kind === 'overlay').length >= 2);
  });

  test('words always sit above decorations, so a burst or confetti never covers them', () => {
    for (const def of TEMPLATES) {
      const p = buildTemplateProject(def);
      const overlays = p.tracks.filter((t) => t.kind === 'overlay'); // top to bottom
      const lastText = overlays.map((t) => t.clips.some((c) => c.type === 'text')).lastIndexOf(true);
      const firstSticker = overlays.findIndex((t) => t.clips.some((c) => c.type === 'sticker'));
      if (lastText >= 0 && firstSticker >= 0) assert.ok(lastText < firstSticker, `${def.id}: a sticker lane sits above a text lane`);
      for (const t of overlays) {
        const kinds = new Set(t.clips.map((c) => c.type));
        assert.ok(kinds.size <= 1, `${def.id}: a lane mixes ${[...kinds].join(' and ')}`);
      }
    }
  });

  test('uploads fill slots in order and everything stays editable', () => {
    const def = getTemplate('travel-postcard')!;
    const mine = [imageAsset('u1'), imageAsset('u2'), videoAsset('u3', 8)];
    const p = buildTemplateProject(def, { assets: mine });
    const slots = listSlots(p);
    assert.deepEqual(slots.map((s) => s.assetId), ['u1', 'u2', 'u3', slots[3]!.assetId]);
    assert.deepEqual(slots.map((s) => s.filled), [true, true, true, false]);
    const third = p.tracks.flatMap((t) => t.clips).find((c) => c.id === slots[2]!.clipId) as VisualClip;
    assert.equal(third.type, 'video');
    // Template text is still ordinary, editable text.
    assert.ok(p.tracks.flatMap((t) => t.clips).some((c) => c.type === 'text' && c.text === 'Greetings from'));
  });

  test('a single upload can replace one slot without disturbing the others', () => {
    const p = buildTemplateProject(getTemplate('before-after')!);
    const [first, second] = listSlots(p);
    const mine = imageAsset('mine');
    const out = replaceClipAsset({ ...p, assets: [...p.assets, mine] }, second!.clipId, mine);
    const after = listSlots(out);
    assert.equal(after[1]!.assetId, 'mine');
    assert.equal(after[1]!.filled, true);
    assert.equal(after[0]!.assetId, first!.assetId);
    assert.equal(after[0]!.filled, false);
  });

  test('fillSlots can restart from slot 1 when asked', () => {
    const p = buildTemplateProject(getTemplate('before-after')!, { assets: [imageAsset('a'), imageAsset('b')] });
    const again = fillSlots(p, [imageAsset('c')], { onlyEmpty: false });
    assert.equal(listSlots(again.project)[0]!.assetId, 'c');
    assert.equal(listSlots(again.project)[1]!.assetId, 'b');
  });
});
