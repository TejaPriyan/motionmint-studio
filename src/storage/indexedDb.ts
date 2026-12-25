import type { ProjectRecord, ProjectStorage } from './types.ts';

const DB_NAME = 'motionmint-studio';
const DB_VERSION = 1;
const PROJECTS = 'projects';
const MEDIA = 'media';

interface MediaRow {
  key: string;
  projectId: string;
  assetId: string;
  blob: Blob;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function isStorageAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

/** Projects and their media files live in the browser's IndexedDB; nothing leaves the device. */
export class IndexedDbStorage implements ProjectStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (!isStorageAvailable()) {
        reject(new Error('This browser does not allow local storage (IndexedDB is unavailable - are you in a private window?).'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(MEDIA)) {
          const store = db.createObjectStore(MEDIA, { keyPath: 'key' });
          store.createIndex('projectId', 'projectId', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        db.onclose = () => {
          this.dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error ?? new Error('Could not open the local database.'));
      req.onblocked = () => reject(new Error('The local database is blocked by another tab. Close other MotionMint tabs and reload.'));
    });
    this.dbPromise.catch(() => {
      this.dbPromise = null;
    });
    return this.dbPromise;
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const db = await this.open();
    return request(db.transaction(PROJECTS, 'readonly').objectStore(PROJECTS).getAll() as IDBRequest<ProjectRecord[]>);
  }

  async getProject(id: string): Promise<ProjectRecord | undefined> {
    const db = await this.open();
    return request(db.transaction(PROJECTS, 'readonly').objectStore(PROJECTS).get(id) as IDBRequest<ProjectRecord | undefined>);
  }

  async putProject(record: ProjectRecord): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(PROJECTS, 'readwrite');
    tx.objectStore(PROJECTS).put(record);
    await done(tx);
  }

  async deleteProject(id: string): Promise<void> {
    const db = await this.open();
    const keys = await request(db.transaction(MEDIA, 'readonly').objectStore(MEDIA).index('projectId').getAllKeys(id));
    const tx = db.transaction([PROJECTS, MEDIA], 'readwrite');
    tx.objectStore(PROJECTS).delete(id);
    for (const key of keys) tx.objectStore(MEDIA).delete(key);
    await done(tx);
  }

  async getMedia(projectId: string, assetId: string): Promise<Blob | undefined> {
    const db = await this.open();
    const row = await request(db.transaction(MEDIA, 'readonly').objectStore(MEDIA).get(`${projectId}:${assetId}`) as IDBRequest<MediaRow | undefined>);
    return row?.blob;
  }

  async putMedia(projectId: string, assetId: string, blob: Blob): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(MEDIA, 'readwrite');
    const row: MediaRow = { key: `${projectId}:${assetId}`, projectId, assetId, blob };
    tx.objectStore(MEDIA).put(row);
    await done(tx);
  }

  async deleteMedia(projectId: string, assetId: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(MEDIA, 'readwrite');
    tx.objectStore(MEDIA).delete(`${projectId}:${assetId}`);
    await done(tx);
  }

  async listMediaIds(projectId: string): Promise<string[]> {
    const db = await this.open();
    const keys = (await request(db.transaction(MEDIA, 'readonly').objectStore(MEDIA).index('projectId').getAllKeys(projectId))) as string[];
    const prefix = `${projectId}:`;
    return keys.map((k) => (k.startsWith(prefix) ? k.slice(prefix.length) : k));
  }
}

let shared: IndexedDbStorage | null = null;
export function getStorage(): IndexedDbStorage {
  if (!shared) shared = new IndexedDbStorage();
  return shared;
}
