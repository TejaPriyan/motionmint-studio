import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { imageAsset, projectWith, videoAsset } from '../core/testkit.ts';
import { MemoryStorage } from '../storage/memory.ts';
import type { ProjectStorage } from '../storage/types.ts';
import { AutoSaver, describeSaveState } from './autosave.ts';
import { EditorStore } from './editorStore.ts';

const blobs = (map: Record<string, Blob> = {}) => ({ getBlob: (id: string) => map[id] });
const rename = (name: string) => (p: ReturnType<EditorStore['getProject']>) => ({ ...p, name });

describe('AutoSaver', () => {
  it('writes a new project and then every change once the editor goes quiet', async () => {
    const storage = new MemoryStorage();
    const store = new EditorStore(projectWith([]));
    const saver = new AutoSaver({ storage, store, blobs: blobs(), delayMs: 5 });
    saver.start({ saveNow: true });
    await saver.flush();
    assert.equal((await storage.listProjects()).length, 1, 'a brand-new project is stored immediately');
    assert.equal(saver.getState().status, 'saved');

    store.commit(rename('Road trip'));
    assert.equal(saver.getState().status, 'unsaved');
    await new Promise((r) => setTimeout(r, 40));
    const [record] = await storage.listProjects();
    assert.equal(record?.name, 'Road trip');
    assert.equal(saver.getState().status, 'saved');
    assert.equal(store.isDirty(), false);
    saver.dispose();
  });

  it('collapses a burst of edits into one write of the latest state', async () => {
    const storage = new MemoryStorage();
    let writes = 0;
    const counting: ProjectStorage = { ...storage, listProjects: () => storage.listProjects(), getProject: (id) => storage.getProject(id), putProject: (r) => (writes++, storage.putProject(r)), deleteProject: (id) => storage.deleteProject(id), getMedia: (a, b) => storage.getMedia(a, b), putMedia: (a, b, c) => storage.putMedia(a, b, c), deleteMedia: (a, b) => storage.deleteMedia(a, b), listMediaIds: (a) => storage.listMediaIds(a) };
    const store = new EditorStore(projectWith([]));
    const saver = new AutoSaver({ storage: counting, store, blobs: blobs(), delayMs: 20 });
    saver.start();
    for (const n of ['a', 'b', 'c', 'd']) store.commit(rename(n));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(writes, 1);
    assert.equal((await storage.listProjects())[0]?.name, 'd');
    saver.dispose();
  });

  it('stores the media files that the project uses', async () => {
    const storage = new MemoryStorage();
    const asset = videoAsset('v1');
    const store = new EditorStore(projectWith([asset, imageAsset('i1')]));
    const file = new Blob(['hello'], { type: 'video/mp4' });
    const saver = new AutoSaver({ storage, store, blobs: blobs({ v1: file }) });
    saver.start({ saveNow: true });
    await saver.flush();
    const id = store.getProject().id;
    assert.ok(await storage.getMedia(id, 'v1'));
    assert.equal(await storage.getMedia(id, 'i1'), undefined, 'a missing file does not stop the project from saving');
    saver.dispose();
  });

  it('reports a failed save honestly and recovers on the next change', async () => {
    const storage = new MemoryStorage();
    let fail = true;
    const flaky: ProjectStorage = {
      listProjects: () => storage.listProjects(),
      getProject: (id) => storage.getProject(id),
      putProject: (r) => (fail ? Promise.reject(new Error('disk full')) : storage.putProject(r)),
      deleteProject: (id) => storage.deleteProject(id),
      getMedia: (a, b) => storage.getMedia(a, b),
      putMedia: (a, b, c) => storage.putMedia(a, b, c),
      deleteMedia: (a, b) => storage.deleteMedia(a, b),
      listMediaIds: (a) => storage.listMediaIds(a),
    };
    const store = new EditorStore(projectWith([]));
    const saver = new AutoSaver({ storage: flaky, store, blobs: blobs(), delayMs: 5 });
    saver.start();
    store.commit(rename('x'));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(saver.getState().status, 'error');
    assert.match(saver.getState().message ?? '', /disk full/);
    assert.equal(store.isDirty(), true, 'the document is still marked unsaved');
    fail = false;
    await saver.flush();
    assert.equal(saver.getState().status, 'saved');
    assert.equal((await storage.listProjects())[0]?.name, 'x');
    saver.dispose();
  });

  it('says so when the browser has no storage', () => {
    const store = new EditorStore(projectWith([]));
    const saver = new AutoSaver({ storage: null, store, blobs: blobs() });
    saver.start();
    assert.equal(saver.getState().status, 'unavailable');
    assert.match(describeSaveState(saver.getState()), /storage unavailable/);
    saver.dispose();
  });

  it('describes each status in plain words', () => {
    const base = { lastSavedAt: null, message: null };
    assert.equal(describeSaveState({ ...base, status: 'saving' }), 'Saving...');
    assert.equal(describeSaveState({ ...base, status: 'unsaved' }), 'Unsaved changes');
    assert.equal(describeSaveState({ ...base, status: 'error' }), 'Not saved');
    assert.equal(describeSaveState({ ...base, status: 'saved' }), 'All changes saved');
    const now = 1_000_000;
    assert.equal(describeSaveState({ ...base, status: 'saved', lastSavedAt: now - 2000 }, now), 'Saved just now');
    assert.equal(describeSaveState({ ...base, status: 'saved', lastSavedAt: now - 30_000 }, now), 'Saved 30s ago');
    assert.equal(describeSaveState({ ...base, status: 'saved', lastSavedAt: now - 5 * 60_000 }, now), 'Saved 5 min ago');
  });
});
