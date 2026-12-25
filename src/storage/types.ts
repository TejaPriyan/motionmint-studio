import type { AspectId, Project } from '../core/types.ts';

/** What is stored for each project: the document plus the metadata the home screen needs. */
export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  aspect: AspectId;
  /** Seconds. */
  duration: number;
  /** Small JPEG data URL for the recent-projects card. */
  thumbnail?: string;
  templateId?: string;
  project: Project;
}

export type ProjectSummary = Omit<ProjectRecord, 'project'>;

/**
 * Minimal persistence surface. The real implementation uses IndexedDB; tests
 * use an in-memory twin so save / load / cleanup logic can run without a browser.
 */
export interface ProjectStorage {
  listProjects(): Promise<ProjectRecord[]>;
  getProject(id: string): Promise<ProjectRecord | undefined>;
  putProject(record: ProjectRecord): Promise<void>;
  /** Removes the record and every media file stored for it. */
  deleteProject(id: string): Promise<void>;
  getMedia(projectId: string, assetId: string): Promise<Blob | undefined>;
  putMedia(projectId: string, assetId: string, blob: Blob): Promise<void>;
  deleteMedia(projectId: string, assetId: string): Promise<void>;
  listMediaIds(projectId: string): Promise<string[]>;
}
