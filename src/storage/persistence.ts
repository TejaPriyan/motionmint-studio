import { getProjectDuration, normalizeProject } from '../core/project.ts';
import type { Project } from '../core/types.ts';
import { uid } from '../core/util.ts';
import type { ProjectRecord, ProjectStorage, ProjectSummary } from './types.ts';

/** Remembers which media blobs are already stored for the open project so each is written once. */
export interface SaveSession {
  saved: Set<string>;
}
export const newSaveSession = (): SaveSession => ({ saved: new Set() });

export interface BlobSource {
  getBlob(assetId: string): Blob | undefined;
}

function friendly(err: unknown): Error {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'QuotaExceededError' || /quota/i.test(msg)) {
    return new Error('Browser storage is full. Remove unused media or delete old projects, then try again.');
  }
  return err instanceof Error ? err : new Error(msg);
}

/**
 * Saves the project document and any media files not stored yet. Media is
 * written BEFORE the document so a crash can never leave a project pointing
 * at files that were never stored. Files no longer used are removed afterwards.
 */
export async function saveProjectState(
  storage: ProjectStorage,
  project: Project,
  blobs: BlobSource,
  session: SaveSession,
  opts: { thumbnail?: string; now?: number } = {},
): Promise<ProjectRecord> {
  try {
    const now = opts.now ?? Date.now();
    for (const asset of project.assets) {
      if (asset.placeholder || session.saved.has(asset.id)) continue;
      const blob = blobs.getBlob(asset.id);
      if (!blob) continue; // missing media stays missing; the project itself still saves
      await storage.putMedia(project.id, asset.id, blob);
      session.saved.add(asset.id);
    }
    const stored: Project = { ...project, updatedAt: now };
    const previous = await storage.getProject(project.id);
    const record: ProjectRecord = {
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: now,
      aspect: project.settings.aspect,
      duration: getProjectDuration(project),
      thumbnail: opts.thumbnail ?? previous?.thumbnail,
      templateId: project.templateId,
      project: stored,
    };
    await storage.putProject(record);
    const keep = new Set(project.assets.map((a) => a.id));
    for (const id of await storage.listMediaIds(project.id)) {
      if (!keep.has(id)) {
        await storage.deleteMedia(project.id, id);
        session.saved.delete(id);
      }
    }
    return record;
  } catch (err) {
    throw friendly(err);
  }
}

export interface LoadedProject {
  project: Project;
  blobs: Map<string, Blob>;
  /** Asset ids whose files could not be found in storage. */
  missing: string[];
  record: ProjectRecord;
}

/** Restores a project. Assets whose media is gone are reported, never fatal. */
export async function loadProjectState(storage: ProjectStorage, id: string): Promise<LoadedProject> {
  const record = await storage.getProject(id);
  if (!record) throw new Error('That project could not be found. It may have been deleted.');
  const project = normalizeProject(record.project);
  const blobs = new Map<string, Blob>();
  const missing: string[] = [];
  for (const asset of project.assets) {
    if (asset.placeholder) continue;
    let blob: Blob | undefined;
    try {
      blob = await storage.getMedia(id, asset.id);
    } catch {
      blob = undefined;
    }
    if (blob) blobs.set(asset.id, blob);
    else missing.push(asset.id);
  }
  return { project, blobs, missing, record };
}

export async function listProjectSummaries(storage: ProjectStorage): Promise<ProjectSummary[]> {
  const records = await storage.listProjects();
  return records
    .map(({ project: _project, ...summary }) => summary)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function renameProjectState(storage: ProjectStorage, id: string, name: string): Promise<void> {
  const rec = await storage.getProject(id);
  if (!rec) return;
  const clean = name.trim() || 'Untitled project';
  await storage.putProject({ ...rec, name: clean, project: { ...rec.project, name: clean } });
}

/** Copies a project and its media under a new id. */
export async function duplicateProjectState(storage: ProjectStorage, id: string): Promise<string> {
  const rec = await storage.getProject(id);
  if (!rec) throw new Error('That project could not be found.');
  const newId = uid('prj');
  const now = Date.now();
  const name = `${rec.name} copy`;
  for (const mediaId of await storage.listMediaIds(id)) {
    const blob = await storage.getMedia(id, mediaId);
    if (blob) await storage.putMedia(newId, mediaId, blob);
  }
  await storage.putProject({ ...rec, id: newId, name, createdAt: now, updatedAt: now, project: { ...rec.project, id: newId, name, createdAt: now, updatedAt: now } });
  return newId;
}

export async function deleteProjectState(storage: ProjectStorage, id: string): Promise<void> {
  await storage.deleteProject(id);
}
