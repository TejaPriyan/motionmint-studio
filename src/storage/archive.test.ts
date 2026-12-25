import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addSequence, imageAsset, projectWith, videoAsset } from '../core/testkit.ts';
import { createTextClip } from '../core/project.ts';
import { addClipAuto } from '../core/timeline.ts';
import { MemoryStorage } from './memory.ts';
import { loadProjectState, newSaveSession, saveProjectState } from './persistence.ts';
import { backupFileName, exportSavedProjectArchive, importProjectBackup, packProjectArchive, unpackProjectArchive } from './archive.ts';

const blobOf = (text: string, type = 'application/octet-stream') => new Blob([text], { type });

describe('portable project archive (.motionmint)', () => {
  test('packs and unpacks a project with media, thumbnail and overlays intact', async () => {
    const v = videoAsset('v1', 8);
    const i = imageAsset('i1');
    let { project } = addSequence(projectWith([v, i]), [
      { asset: v, duration: 5 },
      { asset: i, duration: 2 },
    ]);
    project = { ...project, name: 'Summer Reel' };
    project = addClipAuto(project, createTextClip(1, { text: 'Hello!', duration: 2 })).project;

    const source = {
      getBlob: (id: string) => (id === 'v1' ? blobOf('video-data-123', 'video/mp4') : id === 'i1' ? blobOf('img-data-456', 'image/png') : undefined),
    };
    const archive = packProjectArchive(project, source, { thumbnail: 'data:image/jpeg;base64,TEST' });
    const unpacked = await unpackProjectArchive(archive);

    assert.equal(unpacked.project.id, project.id);
    assert.equal(unpacked.project.name, 'Summer Reel');
    assert.equal(unpacked.thumbnail, 'data:image/jpeg;base64,TEST');
    assert.deepEqual(unpacked.missing, []);
    assert.equal(await unpacked.blobs.get('v1')!.text(), 'video-data-123');
    assert.equal(unpacked.blobs.get('v1')!.type, 'video/mp4');
    assert.equal(await unpacked.blobs.get('i1')!.text(), 'img-data-456');
    assert.equal(unpacked.blobs.get('i1')!.type, 'image/png');
  });

  test('reports assets whose blobs were not included in the archive without failing', async () => {
    const a = imageAsset('a');
    const b = imageAsset('b');
    const project = projectWith([a, b]);
    const archive = packProjectArchive(project, { getBlob: (id) => (id === 'a' ? blobOf('AAA') : undefined) });
    const unpacked = await unpackProjectArchive(archive, { freshId: true });
    assert.notEqual(unpacked.project.id, project.id);
    assert.deepEqual(unpacked.missing, ['b']);
    assert.equal(await unpacked.blobs.get('a')!.text(), 'AAA');
  });

  test('exports from storage and imports back under a fresh id', async () => {
    const storage = new MemoryStorage();
    const a = imageAsset('a1');
    const project = { ...projectWith([a]), name: 'My Backup' };
    await saveProjectState(storage, project, { getBlob: () => blobOf('pixels', 'image/jpeg') }, newSaveSession(), { thumbnail: 'data:image/jpeg;base64,dGh1bWI=' });

    const { blob, fileName } = await exportSavedProjectArchive(storage, project.id);
    assert.equal(fileName, 'My-Backup.motionmint');
    const imported = await importProjectBackup(storage, blob);
    assert.notEqual(imported.projectId, project.id);
    assert.equal(imported.name, 'My Backup');
    assert.equal(imported.missingCount, 0);

    const restored = await loadProjectState(storage, imported.projectId);
    assert.equal(restored.project.name, 'My Backup');
    assert.equal(await restored.blobs.get('a1')!.text(), 'pixels');
    assert.equal(restored.record.thumbnail, 'data:image/jpeg;base64,dGh1bWI=');
  });

  test('strips unsafe thumbnail URLs and malformed placeholders during unpack', async () => {
    const a = {
      ...imageAsset('a1'),
      thumbnail: 'https://evil.example/beacon.png',
      placeholder: { style: 'unknown-style', colors: ['not-a-color'], seed: Number.NaN } as unknown as ReturnType<typeof imageAsset>['placeholder'],
    };
    const project = projectWith([a]);
    const archive = packProjectArchive(project, { getBlob: () => blobOf('pixels', 'image/jpeg') }, {
      thumbnail: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
    });
    const unpacked = await unpackProjectArchive(archive);
    assert.equal(unpacked.thumbnail, undefined);
    assert.equal(unpacked.project.assets[0]!.thumbnail, undefined);
    assert.equal(unpacked.project.assets[0]!.placeholder, undefined);
  });

  test('rejects invalid, corrupt or truncated archive files clearly', async () => {
    await assert.rejects(() => unpackProjectArchive(new Blob(['too short'])), /too small/i);
    await assert.rejects(() => unpackProjectArchive(new Blob(['not a motionmint archive at all'])), /not a valid MotionMint/i);

    const a = imageAsset('a');
    const archive = packProjectArchive(projectWith([a]), { getBlob: () => blobOf('1234567890') });
    const truncated = archive.slice(0, archive.size - 3);
    await assert.rejects(() => unpackProjectArchive(truncated), /truncated/i);
  });

  test('sanitizes backup filenames', () => {
    assert.equal(backupFileName('  Road Trip: 2026! '), 'Road-Trip-2026.motionmint');
    assert.equal(backupFileName('   '), 'motionmint-project.motionmint');
  });
});
