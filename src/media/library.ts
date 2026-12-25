import type { Asset, AssetKind } from '../core/types.ts';
import { validateFile, type ImportIssue } from './fileTypes.ts';
import { probeFile } from './probe.ts';

/**
 * Owns the media files of one open project: the Blobs, the object URLs made
 * from them (created lazily, revoked on removal / dispose) and which assets
 * could not be restored from storage.
 */
export class MediaLibrary {
  private blobs = new Map<string, Blob>();
  private urls = new Map<string, string>();
  private missing = new Set<string>();
  private listeners = new Set<() => void>();
  /** Bumped on every change so React can re-render with useSyncExternalStore. */
  version = 0;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = (): number => this.version;

  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }

  setBlob(assetId: string, blob: Blob) {
    this.revokeUrl(assetId);
    this.blobs.set(assetId, blob);
    this.missing.delete(assetId);
    this.emit();
  }
  getBlob(assetId: string): Blob | undefined {
    return this.blobs.get(assetId);
  }
  has(assetId: string): boolean {
    return this.blobs.has(assetId);
  }
  ids(): string[] {
    return [...this.blobs.keys()];
  }

  /** Object URL for an asset, created on first use. */
  getUrl(assetId: string): string | undefined {
    const existing = this.urls.get(assetId);
    if (existing) return existing;
    const blob = this.blobs.get(assetId);
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    this.urls.set(assetId, url);
    return url;
  }

  private revokeUrl(assetId: string) {
    const url = this.urls.get(assetId);
    if (url) {
      URL.revokeObjectURL(url);
      this.urls.delete(assetId);
    }
  }

  remove(assetId: string) {
    this.revokeUrl(assetId);
    this.blobs.delete(assetId);
    this.missing.delete(assetId);
    this.emit();
  }

  markMissing(assetId: string) {
    this.missing.add(assetId);
    this.emit();
  }
  isMissing(assetId: string): boolean {
    return this.missing.has(assetId);
  }
  missingIds(): string[] {
    return [...this.missing];
  }

  /** Revoke every object URL and drop every blob. Call when the editor closes. */
  dispose() {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
    this.blobs.clear();
    this.missing.clear();
    this.listeners.clear();
  }
}

export interface ImportResult {
  assets: Asset[];
  issues: ImportIssue[];
}

/** Validate, decode metadata for and register each file. One bad file never blocks the others. */
export async function importFiles(
  files: File[],
  library: MediaLibrary,
  opts: { allowed?: AssetKind[]; onProgress?: (done: number, total: number, name: string) => void } = {},
): Promise<ImportResult> {
  const assets: Asset[] = [];
  const issues: ImportIssue[] = [];
  let done = 0;
  for (const file of files) {
    opts.onProgress?.(done, files.length, file.name);
    const check = validateFile(file, opts.allowed);
    if (!check.ok) {
      issues.push({ fileName: file.name, message: check.message, severity: 'error' });
    } else {
      try {
        const asset = await probeFile(file, check.kind);
        library.setBlob(asset.id, file);
        assets.push(asset);
        if (check.warning) issues.push({ fileName: file.name, message: check.warning, severity: 'warning' });
      } catch (err) {
        issues.push({ fileName: file.name, message: err instanceof Error ? err.message : `${file.name} could not be imported.`, severity: 'error' });
      }
    }
    done++;
    opts.onProgress?.(done, files.length, file.name);
  }
  return { assets, issues };
}
