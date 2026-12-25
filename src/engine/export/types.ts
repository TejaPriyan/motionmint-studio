import type { FrameRate, Project } from '../../core/types.ts';
import type { MediaLibrary } from '../../media/library.ts';
import type { ExportFormat } from './capabilities.ts';

export type ExportStage = 'preparing' | 'audio' | 'video' | 'finalizing' | 'verifying' | 'done';

export interface ExportProgress {
  stage: ExportStage;
  /** Overall progress, 0..1. */
  fraction: number;
  message: string;
  frame?: number;
  frames?: number;
  /** Estimated seconds remaining (only once enough frames were rendered to know). */
  etaSeconds?: number;
}

export interface ExportJob {
  project: Project;
  library: MediaLibrary;
  width: number;
  height: number;
  fps: FrameRate;
  bitrate: number;
  /** Seconds of video to render. */
  duration: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}

export interface Verification {
  /** 'playback' = the finished file was opened and a frame decoded; 'structure' = only its container could be checked. */
  level: 'playback' | 'structure';
  /** Duration the browser reported when it opened the file. */
  measuredDuration?: number;
  /** Why the check could not go further (shown to the person). */
  note?: string;
}

export interface ExportResult {
  blob: Blob;
  format: ExportFormat;
  /** What the file really is, e.g. "MP4 (H.264 + AAC)". */
  description: string;
  mime: string;
  extension: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  hasAudio: boolean;
  /** Things the person should know (e.g. media whose audio could not be decoded). */
  warnings: string[];
  /** Seconds the export took. */
  elapsed: number;
  /** Filled in by runExport once the finished file has been checked. */
  verification?: Verification;
}

export class ExportCancelledError extends Error {
  constructor() {
    super('Export cancelled');
    this.name = 'ExportCancelledError';
  }
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new ExportCancelledError();
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
