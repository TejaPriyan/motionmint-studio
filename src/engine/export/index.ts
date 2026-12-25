import { outputSize } from '../../core/constants.ts';
import { getProjectDuration } from '../../core/project.ts';
import type { Project } from '../../core/types.ts';
import type { MediaLibrary } from '../../media/library.ts';
import { videoBitrate, type ExportOptions, type FormatSupport } from './capabilities.ts';
import { exportWebm } from './recorderExport.ts';
import { ExportCancelledError, type ExportJob, type ExportProgress, type ExportResult } from './types.ts';
import { ExportVerificationError, verifyExport } from './verify.ts';
import { exportMp4 } from './webcodecsExport.ts';
import { ReorderedFramesError } from './mp4mux.ts';

export * from './capabilities.ts';
export * from './types.ts';
export { ExportVerificationError } from './verify.ts';

/** Exports are assembled in memory, so very large ones are refused with a clear reason instead of crashing the tab. */
export const MAX_EXPORT_BYTES = 1.5 * 1024 ** 3;

export function estimateExportBytes(project: Project, opts: Pick<ExportOptions, 'resolution' | 'fps' | 'quality'>): number {
  const { width, height } = outputSize(project.settings.aspect, opts.resolution);
  const seconds = getProjectDuration(project);
  return Math.round((videoBitrate(width, height, opts.fps, opts.quality) / 8 + 16000) * seconds);
}

export interface RunExportRequest {
  project: Project;
  library: MediaLibrary;
  options: ExportOptions;
  support: FormatSupport;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}

function isAbort(err: unknown): boolean {
  return err instanceof ExportCancelledError || (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError');
}

/** Renders the project to a real file and verifies it. Never resolves with a file that failed its check. */
export async function runExport(req: RunExportRequest): Promise<ExportResult> {
  const { project, library, options, support, signal, onProgress } = req;
  const duration = getProjectDuration(project);
  if (duration <= 0) throw new Error('There is nothing to export yet. Add a clip to the timeline first.');
  if (estimateExportBytes(project, options) > MAX_EXPORT_BYTES) {
    throw new Error('This export would be larger than a browser can safely build in memory. Lower the resolution, frame rate or quality, or export a shorter video.');
  }
  const { width, height } = outputSize(project.settings.aspect, options.resolution);
  const job: ExportJob = {
    project,
    library,
    width,
    height,
    fps: options.fps,
    bitrate: videoBitrate(width, height, options.fps, options.quality),
    duration,
    signal,
    onProgress,
  };

  let result: ExportResult;
  try {
    if (options.format === 'mp4') {
      if (!support.available || !support.avcCodec) throw new Error(support.reason ?? 'MP4 export is not available in this browser.');
      const settings = { avcCodec: support.avcCodec, audioCodec: support.audioCodec ?? null, latency: 'quality' as const };
      try {
        result = await exportMp4(job, settings);
      } catch (err) {
        if (!(err instanceof ReorderedFramesError)) throw err;
        onProgress({ stage: 'preparing', fraction: 0.01, message: 'Retrying with a compatible encoder mode...' });
        result = await exportMp4(job, { ...settings, latency: 'realtime' });
      }
    } else {
      if (!support.available || !support.recorderMime) throw new Error(support.reason ?? 'WebM export is not available in this browser.');
      result = await exportWebm(job, support.recorderMime);
    }
  } catch (err) {
    if (signal.aborted || isAbort(err)) throw new ExportCancelledError();
    throw err;
  }

  onProgress({ stage: 'verifying', fraction: 0.98, message: 'Checking the finished file...' });
  const verification = await verifyExport(result, signal);
  onProgress({ stage: 'done', fraction: 1, message: 'Done' });
  return { ...result, verification };
}

/** Turns whatever went wrong into one plain sentence a person can act on. */
export function describeExportError(err: unknown): string {
  if (isAbort(err)) return 'Export cancelled.';
  if (err instanceof ExportVerificationError) return err.message;
  if (err instanceof DOMException) {
    if (err.name === 'QuotaExceededError') return 'The browser ran out of memory or storage while exporting. Try a lower resolution or a shorter video.';
    if (err.name === 'NotSupportedError' || err.name === 'EncodingError') return "Your browser's encoder rejected these settings. Try a lower resolution or frame rate, or export as WebM.";
  }
  if (err instanceof RangeError && /memory|allocation|array buffer/i.test(err.message)) return 'The browser ran out of memory while exporting. Try a lower resolution or a shorter video.';
  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong while exporting.';
}

/** Hands the finished file to the browser's download flow. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser time to start the download before the URL is released.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
