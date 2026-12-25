import type { ProjectRecord, ProjectStorage } from './types.ts';

/** In-memory ProjectStorage (used by unit tests). Values are structured-cloned like IndexedDB does. */
export class MemoryStorage implements ProjectStorage {
  projects = new Map<string, ProjectRecord>();
  media = new Map<string, Blob>();
  /** Test hook: make the next writes fail with this error. */
  failWith: Error | null = null;

  private key(projectId: string, assetId: string) {
    return `${projectId}:${assetId}`;
  }
  private maybeFail() {
    if (this.failWith) throw this.failWith;
  }

  async listProjects(): Promise<ProjectRecord[]> {
    return [...this.projects.values()].map((r) => structuredClone(r));
  }
  async getProject(id: string): Promise<ProjectRecord | undefined> {
    const r = this.projects.get(id);
    return r ? structuredClone(r) : undefined;
  }
  async putProject(record: ProjectRecord): Promise<void> {
    this.maybeFail();
    this.projects.set(record.id, structuredClone(record));
  }
  async deleteProject(id: string): Promise<void> {
    this.projects.delete(id);
    for (const k of [...this.media.keys()]) if (k.startsWith(`${id}:`)) this.media.delete(k);
  }
  async getMedia(projectId: string, assetId: string): Promise<Blob | undefined> {
    return this.media.get(this.key(projectId, assetId));
  }
  async putMedia(projectId: string, assetId: string, blob: Blob): Promise<void> {
    this.maybeFail();
    this.media.set(this.key(projectId, assetId), blob);
  }
  async deleteMedia(projectId: string, assetId: string): Promise<void> {
    this.media.delete(this.key(projectId, assetId));
  }
  async listMediaIds(projectId: string): Promise<string[]> {
    const prefix = `${projectId}:`;
    return [...this.media.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  }
}
