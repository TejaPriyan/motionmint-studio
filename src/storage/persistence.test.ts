import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStorage } from './memory.ts';
import { deleteProjectState, duplicateProjectState, listProjectSummaries, loadProjectState, newSaveSession, renameProjectState, saveProjectState } from './persistence.ts';
import { addSequence, imageAsset, projectWith, videoAsset } from '../core/testkit.ts';
import { buildTemplateProject, getTemplate } from '../core/templates.ts';
import { listSlots, splitClip } from '../core/timeline.ts';
import { createTextClip } from '../core/project.ts';
import { addClipAuto } from '../core/timeline.ts';

const blobOf = (text: string) => new Blob([text], { type: 'application/octet-stream' });
const library = (entries: Record<string, Blob>) => ({ getBlob: (id: string) => entries[id] });

describe('project persistence', () => {
  test('saves and restores timeline, settings and media', async () => {
    const storage = new MemoryStorage();
    const v = videoAsset('v1', 8);
    const i = imageAsset('i1');
    let { project, ids } = addSequence(projectWith([v, i]), [{ asset: v, duration: 5 }, { asset: i, duration: 2 }]);
    project = { ...project, name: 'My edit', settings: { ...project.settings, aspect: '16:9', fps: 60 } };
    project = splitClip(project, ids[0]!, 2).project;
    project = addClipAuto(project, createTextClip(1, { text: 'Hello world', duration: 2 })).project;
    const session = newSaveSession();
    await saveProjectState(storage, project, library({ v1: blobOf('video-bytes'), i1: blobOf('image-bytes') }), session, { thumbnail: 'data:image/jpeg;base64,AAAA' });

    const loaded = await loadProjectState(storage, project.id);
    assert.deepEqual(loaded.missing, []);
    assert.equal(loaded.project.name, 'My edit');
    assert.equal(loaded.project.settings.aspect, '16:9');
    assert.equal(loaded.project.settings.fps, 60);
    assert.equal(loaded.project.tracks.flatMap((t) => t.clips).length, project.tracks.flatMap((t) => t.clips).length);
    assert.equal(await loaded.blobs.get('v1')!.text(), 'video-bytes');
    assert.equal(await loaded.blobs.get('i1')!.text(), 'image-bytes');
    const text = loaded.project.tracks.flatMap((t) => t.clips).find((c) => c.type === 'text');
    assert.equal(text && 'text' in text ? text.text : '', 'Hello world');
  });

  test('media is stored once per session, and removed assets are cleaned up', async () => {
    const storage = new MemoryStorage();
    const a = imageAsset('a');
    const b = imageAsset('b');
    const project = projectWith([a, b]);
    const session = newSaveSession();
    const lib = library({ a: blobOf('A'), b: blobOf('B') });
    await saveProjectState(storage, project, lib, session);
    assert.deepEqual((await storage.listMediaIds(project.id)).sort(), ['a', 'b']);
    let writes = 0;
    const original = storage.putMedia.bind(storage);
    storage.putMedia = async (...args) => {
      writes++;
      return original(...args);
    };
    await saveProjectState(storage, project, lib, session);
    assert.equal(writes, 0);
    await saveProjectState(storage, { ...project, assets: [a] }, lib, session);
    assert.deepEqual(await storage.listMediaIds(project.id), ['a']);
    // Undoing the removal brings the asset back and it is re-stored.
    await saveProjectState(storage, project, lib, session);
    assert.deepEqual((await storage.listMediaIds(project.id)).sort(), ['a', 'b']);
  });

  test('missing media is reported without failing the load', async () => {
    const storage = new MemoryStorage();
    const a = imageAsset('a');
    const b = imageAsset('b');
    const project = projectWith([a, b]);
    await saveProjectState(storage, project, library({ a: blobOf('A'), b: blobOf('B') }), newSaveSession());
    await storage.deleteMedia(project.id, 'b'); // e.g. the browser evicted it
    const loaded = await loadProjectState(storage, project.id);
    assert.deepEqual(loaded.missing, ['b']);
    assert.ok(loaded.blobs.has('a'));
    assert.equal(loaded.project.assets.length, 2);
  });

  test('template edits survive a save and reopen', async () => {
    const storage = new MemoryStorage();
    const def = getTemplate('daily-recap')!;
    const mine = [imageAsset('p1'), imageAsset('p2')];
    let project = buildTemplateProject(def, { assets: mine });
    // Edit a template text placeholder.
    project = { ...project, tracks: project.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.type === 'text' && c.text === 'DAILY RECAP' ? { ...c, text: 'MY SUNDAY' } : c)) })) };
    await saveProjectState(storage, project, library({ p1: blobOf('1'), p2: blobOf('2') }), newSaveSession());
    const loaded = await loadProjectState(storage, project.id);
    assert.equal(loaded.project.templateId, 'daily-recap');
    const slots = listSlots(loaded.project);
    assert.equal(slots.length, 5);
    assert.deepEqual(slots.map((s) => s.filled), [true, true, false, false, false]);
    assert.ok(loaded.project.tracks.flatMap((t) => t.clips).some((c) => c.type === 'text' && c.text === 'MY SUNDAY'));
    assert.deepEqual(loaded.missing, []); // generated placeholders need no stored file
  });

  test('summaries are sorted newest first and carry the thumbnail and aspect ratio', async () => {
    const storage = new MemoryStorage();
    const p1 = { ...projectWith([]), name: 'Older' };
    const p2 = { ...projectWith([]), name: 'Newer', settings: { ...projectWith([]).settings, aspect: '1:1' as const } };
    await saveProjectState(storage, p1, library({}), newSaveSession(), { now: 1000, thumbnail: 'data:t1' });
    await saveProjectState(storage, p2, library({}), newSaveSession(), { now: 2000, thumbnail: 'data:t2' });
    const list = await listProjectSummaries(storage);
    assert.deepEqual(list.map((s) => s.name), ['Newer', 'Older']);
    assert.equal(list[0]!.aspect, '1:1');
    assert.equal(list[0]!.thumbnail, 'data:t2');
    assert.equal(list[0]!.updatedAt, 2000);
    assert.ok(!('project' in list[0]!));
  });

  test('a later save keeps the previous thumbnail when none is supplied', async () => {
    const storage = new MemoryStorage();
    const p = projectWith([]);
    await saveProjectState(storage, p, library({}), newSaveSession(), { thumbnail: 'data:first' });
    await saveProjectState(storage, p, library({}), newSaveSession());
    assert.equal((await storage.getProject(p.id))!.thumbnail, 'data:first');
  });

  test('rename, duplicate and delete', async () => {
    const storage = new MemoryStorage();
    const a = imageAsset('a');
    const p = projectWith([a]);
    await saveProjectState(storage, p, library({ a: blobOf('A') }), newSaveSession());
    await renameProjectState(storage, p.id, '  Holiday  ');
    assert.equal((await storage.getProject(p.id))!.name, 'Holiday');
    assert.equal((await storage.getProject(p.id))!.project.name, 'Holiday');

    const copyId = await duplicateProjectState(storage, p.id);
    assert.notEqual(copyId, p.id);
    const copy = await loadProjectState(storage, copyId);
    assert.equal(copy.project.id, copyId);
    assert.equal(await copy.blobs.get('a')!.text(), 'A');

    await deleteProjectState(storage, p.id);
    assert.equal(await storage.getProject(p.id), undefined);
    assert.deepEqual(await storage.listMediaIds(p.id), []);
    assert.deepEqual(await storage.listMediaIds(copyId), ['a']); // the copy is untouched
  });

  test('loading an unknown project gives a readable error', async () => {
    await assert.rejects(() => loadProjectState(new MemoryStorage(), 'nope'), /could not be found/);
  });

  test('storage-full errors become a readable message', async () => {
    const storage = new MemoryStorage();
    const err = new Error('The quota has been exceeded.');
    err.name = 'QuotaExceededError';
    storage.failWith = err;
    await assert.rejects(() => saveProjectState(storage, projectWith([]), library({}), newSaveSession()), /storage is full/i);
  });
});
