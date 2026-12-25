/**
 * Portable single-file project backup & restore (.motionmint).
 *
 * Binary layout (zero dependencies, no base64 inflation):
 *   [0..7]   ASCII magic "MMPRJ01\0"
 *   [8..11]  uint32 BE: byte length of UTF-8 JSON manifest
 *   [12..]   UTF-8 JSON manifest: { version: 1, project, thumbnail?, blobs: [{ id, mime, size }] }
 *   [...]    Raw media bytes for each entry in `manifest.blobs`, in order.
 */
import { normalizeProject, sanitizeDataImageUrl } from '../core/project.ts';
import type { Project } from '../core/types.ts';
import { uid } from '../core/util.ts';
import { loadProjectState, newSaveSession, saveProjectState, type BlobSource } from './persistence.ts';
import type { ProjectStorage } from './types.ts';

const MAGIC = new Uint8Array([0x4d, 0x4d, 0x50, 0x52, 0x4a, 0x30, 0x31, 0x00]); // "MMPRJ01\0"
const MAX_MANIFEST_BYTES = 64 * 1024 * 1024;

interface ManifestBlob {
  id: string;
  mime: string;
  size: number;
}

interface ArchiveManifest {
  version: 1;
  project: Project;
  thumbnail?: string;
  blobs: ManifestBlob[];
}

export interface UnpackedArchive {
  project: Project;
  blobs: Map<string, Blob>;
  missing: string[];
  thumbnail?: string;
}

export const BACKUP_EXTENSION = 'motionmint';

export function backupFileName(projectName: string): string {
  const base = projectName.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').slice(0, 60) || 'motionmint-project';
  return `${base}.${BACKUP_EXTENSION}`;
}

/** Packs a project and all available media blobs into a single `.motionmint` Blob. */
export function packProjectArchive(project: Project, source: BlobSource, opts: { thumbnail?: string } = {}): Blob {
  const blobsMeta: ManifestBlob[] = [];
  const mediaParts: BlobPart[] = [];
  for (const asset of project.assets) {
    if (asset.placeholder) continue;
    const blob = source.getBlob(asset.id);
    if (!blob) continue;
    blobsMeta.push({ id: asset.id, mime: blob.type || asset.mime || 'application/octet-stream', size: blob.size });
    mediaParts.push(blob);
  }
  const manifest: ArchiveManifest = {
    version: 1,
    project,
    thumbnail: opts.thumbnail,
    blobs: blobsMeta,
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const head = new Uint8Array(12);
  head.set(MAGIC, 0);
  new DataView(head.buffer).setUint32(8, jsonBytes.byteLength, false);
  return new Blob([head as BlobPart, jsonBytes as BlobPart, ...mediaParts], { type: 'application/octet-stream' });
}

/** Reads and validates a `.motionmint` archive Blob. Gives a fresh project id when `freshId` is true. */
export async function unpackProjectArchive(blob: Blob, opts: { freshId?: boolean } = {}): Promise<UnpackedArchive> {
  if (blob.size < 16) throw new Error('This file is too small to be a MotionMint backup.');
  const headBuf = await blob.slice(0, 12).arrayBuffer();
  const head = new Uint8Array(headBuf);
  for (let i = 0; i < MAGIC.length; i++) {
    if (head[i] !== MAGIC[i]) throw new Error('This file is not a valid MotionMint project backup (.motionmint).');
  }
  const manifestLen = new DataView(headBuf).getUint32(8, false);
  if (manifestLen === 0 || manifestLen > MAX_MANIFEST_BYTES || 12 + manifestLen > blob.size) {
    throw new Error('This MotionMint backup looks damaged or incomplete.');
  }
  let manifest: ArchiveManifest;
  try {
    const text = new TextDecoder().decode(await blob.slice(12, 12 + manifestLen).arrayBuffer());
    manifest = JSON.parse(text) as ArchiveManifest;
  } catch {
    throw new Error('The project data inside this backup could not be read.');
  }
  if (!manifest || manifest.version !== 1 || !manifest.project) {
    throw new Error('This backup uses an unsupported format version.');
  }
  const normalized = normalizeProject(manifest.project);
  const now = Date.now();
  const project: Project = opts.freshId ? { ...normalized, id: uid('prj'), createdAt: now, updatedAt: now } : normalized;

  const blobs = new Map<string, Blob>();
  let offset = 12 + manifestLen;
  const entries = Array.isArray(manifest.blobs) ? manifest.blobs : [];
  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.size !== 'number' || entry.size < 0 || !Number.isFinite(entry.size)) {
      throw new Error('The media table inside this backup is damaged.');
    }
    if (offset + entry.size > blob.size) {
      throw new Error('This backup appears truncated — some media data is missing.');
    }
    blobs.set(entry.id, blob.slice(offset, offset + entry.size, entry.mime || 'application/octet-stream'));
    offset += entry.size;
  }

  const missing: string[] = [];
  for (const asset of project.assets) {
    if (!asset.placeholder && !blobs.has(asset.id)) missing.push(asset.id);
  }
  return {
    project,
    blobs,
    missing,
    thumbnail: sanitizeDataImageUrl(manifest.thumbnail),
  };
}

/** Exports a saved project from storage into a `.motionmint` archive Blob. */
export async function exportSavedProjectArchive(storage: ProjectStorage, id: string): Promise<{ blob: Blob; fileName: string }> {
  const loaded = await loadProjectState(storage, id);
  const blob = packProjectArchive(loaded.project, { getBlob: (assetId) => loaded.blobs.get(assetId) }, { thumbnail: loaded.record.thumbnail });
  return { blob, fileName: backupFileName(loaded.project.name) };
}

/** Imports a `.motionmint` backup file into storage as a new project and returns its id. */
export async function importProjectBackup(storage: ProjectStorage, file: Blob): Promise<{ projectId: string; name: string; missingCount: number }> {
  const unpacked = await unpackProjectArchive(file, { freshId: true });
  await saveProjectState(storage, unpacked.project, { getBlob: (id) => unpacked.blobs.get(id) }, newSaveSession(), {
    thumbnail: unpacked.thumbnail,
  });
  return { projectId: unpacked.project.id, name: unpacked.project.name, missingCount: unpacked.missing.length };
}
