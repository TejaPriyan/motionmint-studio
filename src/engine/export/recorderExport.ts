/**
 * Real-time WebM export (fallback when MP4 / WebCodecs is unavailable). The
 * project plays through the same Player used by the preview onto a canvas of
 * the export size, and the browser's MediaRecorder captures that canvas plus
 * the mixed audio. It takes as long as the video lasts.
 */
import { projectHasAudio } from './capabilities.ts';
import { AudioRouter } from '../audio.ts';
import { Player } from '../player.ts';
import { fixWebmDuration } from './webmFix.ts';
import { ExportCancelledError, type ExportJob, type ExportResult } from './types.ts';

export async function exportWebm(job: ExportJob, mime: string): Promise<ExportResult> {
  const started = performance.now();
  const { project, width, height, fps, duration, signal, onProgress } = job;
  const warnings: string[] = [];
  const withAudio = projectHasAudio(project);

  onProgress({ stage: 'preparing', fraction: 0.02, message: 'Preparing media...' });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const router = new AudioRouter({ stream: true, monitor: false });
  const player = new Player({ getProject: () => project, library: job.library, fixedSize: { width, height }, router });
  player.attachCanvas(canvas);

  let activeStream: MediaStream | null = null;
  const cleanup = () => {
    document.removeEventListener('visibilitychange', onVisibility);
    if (activeStream) {
      for (const track of activeStream.getTracks()) track.stop();
      activeStream = null;
    }
    player.dispose();
  };
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];

  // A hidden tab throttles animation frames, which would corrupt the timing of a
  // real-time recording, so recording pauses while the tab is hidden.
  let hiddenPause = false;
  function onVisibility() {
    if (!recorder || recorder.state === 'inactive') return;
    if (document.hidden && player.playing) {
      hiddenPause = true;
      player.pause();
      if (recorder.state === 'recording') recorder.pause();
      onProgress({ stage: 'video', fraction: progressFraction(), message: 'Paused - bring this tab back to the front to continue' });
    } else if (!document.hidden && hiddenPause) {
      hiddenPause = false;
      if (recorder.state === 'paused') recorder.resume();
      player.play();
    }
  }
  document.addEventListener('visibilitychange', onVisibility);
  const progressFraction = () => 0.05 + Math.min(1, player.time / Math.max(0.001, duration)) * 0.87;

  try {
    // Make sure every image / first video frame is decodable before the clock starts.
    await player.resources.prepareFrame(project, 0).catch(() => undefined);
    player.seek(0);
    player.renderNow();

    const stream = canvas.captureStream(fps);
    activeStream = stream;
    if (withAudio) {
      const audioStream = router.stream;
      if (audioStream) for (const track of audioStream.getAudioTracks()) stream.addTrack(track);
      else warnings.push('This browser could not capture audio, so the video was recorded without sound.');
    }
    const bits = job.bitrate;
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bits, audioBitsPerSecond: 128000 });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    let rejectRec: ((err: Error) => void) | null = null;
    const recorderError = new Promise<never>((_, reject) => {
      rejectRec = reject;
    });
    const stopped = new Promise<void>((resolve, reject) => {
      recorder!.onstop = () => resolve();
      recorder!.onerror = (e) => {
        const err = (e as unknown as { error?: Error }).error ?? new Error('The browser reported a recording error.');
        rejectRec?.(err);
        reject(err);
      };
    });
    // Avoid unhandled rejection if recorder fails before `await stopped` is reached.
    stopped.catch(() => undefined);
    const finished = new Promise<void>((resolve) => {
      const unsub = player.subscribe(() => {
        if (!player.playing && !hiddenPause && player.time >= duration - 0.001) {
          unsub();
          resolve();
        }
      });
    });
    recorder.start(250);
    await player.router.resume();
    player.play();
    onProgress({ stage: 'video', fraction: 0.05, message: 'Recording in real time...' });

    const ticker = window.setInterval(() => {
      if (hiddenPause) return;
      const f = progressFraction();
      onProgress({ stage: 'video', fraction: f, message: 'Recording in real time...', etaSeconds: Math.max(0, duration - player.time) });
    }, 200);
    let onAbort: (() => void) | null = null;
    const abort = new Promise<never>((_, reject) => {
      onAbort = () => reject(new ExportCancelledError());
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      await Promise.race([finished, abort, recorderError]);
    } finally {
      window.clearInterval(ticker);
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
    onProgress({ stage: 'finalizing', fraction: 0.94, message: 'Finishing recording...' });
    // Let the last frame reach the recorder before stopping.
    await new Promise((r) => setTimeout(r, 250));
    if (signal.aborted) throw new ExportCancelledError();
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
  } catch (err) {
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
    }
    cleanup();
    throw err;
  }
  cleanup();
  if (signal.aborted) throw new ExportCancelledError();

  let blob = new Blob(chunks, { type: (recorder as MediaRecorder).mimeType || mime });
  if (blob.size === 0) throw new Error('The browser produced an empty recording.');
  onProgress({ stage: 'finalizing', fraction: 0.97, message: 'Making the file seekable...' });
  blob = await fixWebmDuration(blob, duration * 1000);

  const codecs = mime.includes('vp9') ? 'VP9' : 'VP8';
  return {
    blob,
    format: 'webm',
    description: `WebM (${codecs}${withAudio ? ' + Opus' : ''})`,
    mime: 'video/webm',
    extension: 'webm',
    width,
    height,
    fps,
    duration,
    hasAudio: withAudio,
    warnings,
    elapsed: (performance.now() - started) / 1000,
  };
}
