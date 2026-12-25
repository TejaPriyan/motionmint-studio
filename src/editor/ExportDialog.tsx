import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { LuCircleAlert, LuCircleCheck, LuDownload, LuFilm, LuLoader } from 'react-icons/lu';
import { FRAME_RATES, outputSize, RESOLUTIONS, resolutionLabel } from '../core/constants.ts';
import { getProjectDuration } from '../core/project.ts';
import type { FrameRate } from '../core/types.ts';
import { formatBytes, formatDuration } from '../core/util.ts';
import { supportsCanvasFilter } from '../engine/compositor.ts';
import {
  describeExportError,
  detectFormats,
  downloadBlob,
  estimateExportBytes,
  exportFileName,
  ExportCancelledError,
  MAX_EXPORT_BYTES,
  runExport,
  type ExportFormat,
  type ExportOptions,
  type ExportProgress,
  type ExportQuality,
  type ExportResult,
  type FormatSupport,
} from '../engine/export/index.ts';
import { useProject, useSession } from '../state/hooks.ts';
import { Modal } from '../ui/Modal.tsx';
import { Button, Segmented } from '../ui/controls.tsx';
import { useFeedback } from '../ui/feedback.tsx';

type Phase = 'setup' | 'running' | 'done' | 'error';

const QUALITY_LABEL: Record<ExportQuality, string> = { draft: 'Smaller file', standard: 'Balanced', high: 'Best quality' };

function ProgressBar({ fraction, label }: { fraction: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  return (
    <div className="bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="bar__fill" style={{ '--pct': `${pct}%` } as CSSProperties} />
    </div>
  );
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const project = useProject();
  const { toast } = useFeedback();

  const [options, setOptions] = useState<ExportOptions>(() => ({ format: 'mp4', resolution: project.settings.resolution, fps: project.settings.fps, quality: 'standard' }));
  const [supports, setSupports] = useState<FormatSupport[] | null>(null);
  const [autoNote, setAutoNote] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('setup');
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const announced = useRef('');
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    if (!result) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(result.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  const duration = getProjectDuration(project);
  const size = outputSize(project.settings.aspect, options.resolution);
  const bytes = estimateExportBytes(project, options);
  const tooBig = bytes > MAX_EXPORT_BYTES;

  /* ------------------------------------------------ what can this browser do? */
  useEffect(() => {
    let live = true;
    setSupports(null);
    detectFormats(project, options)
      .then((res) => live && setSupports(res))
      .catch(() => live && setSupports([]));
    return () => {
      live = false;
    };
    // The probe depends on the shape of the output, not on which format is highlighted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, options.resolution, options.fps, options.quality]);

  // If the chosen format cannot be produced here but the other can, switch and say so.
  useEffect(() => {
    if (!supports || supports.length === 0) return;
    const chosen = supports.find((s) => s.format === options.format);
    if (chosen?.available) return;
    const other = supports.find((s) => s.available);
    if (other) {
      setOptions((o) => ({ ...o, format: other.format }));
      setAutoNote(`${chosen?.label ?? 'That format'} is not available with these settings in this browser, so ${other.label} is selected.`);
    }
  }, [supports, options.format]);

  // Never let a running export outlive the dialog, and warn before the tab is closed mid-export.
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (phase !== 'running') return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [phase]);

  const current = supports?.find((s) => s.format === options.format);
  const anyAvailable = !!supports?.some((s) => s.available);

  /* --------------------------------------------------------------- warnings */
  const warnings = useMemo(() => {
    const list: string[] = [];
    const used = new Set<string>();
    let filtered = false;
    for (const t of project.tracks) {
      for (const c of t.clips) {
        if ('assetId' in c) used.add(c.assetId);
        if (c.type === 'video' || c.type === 'image') {
          const a = c.adjust;
          if (c.filter !== 'none' || a.brightness || a.contrast || a.saturation || a.blur) filtered = true;
        }
      }
    }
    const missing = session.library.missingIds().filter((id) => used.has(id));
    if (missing.length) list.push(`${missing.length} ${missing.length === 1 ? 'file is' : 'files are'} missing and will show as a hatched placeholder in the export. Add them again from the Media panel first.`);
    if (filtered && !supportsCanvasFilter) list.push('This browser cannot draw filters, color adjustments or blur, so the export will not include them. Use Chrome, Edge or Firefox for those.');
    if (tooBig) list.push('This is too large for a browser to build in memory. Lower the resolution, frame rate or quality.');
    return list;
  }, [project, session.library, tooBig]);

  /* ------------------------------------------------------------------ run */
  const start = async () => {
    if (!current?.available || duration <= 0 || tooBig) return;
    session.player.pause();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setResult(null);
    setProgress({ stage: 'preparing', fraction: 0, message: 'Getting ready...' });
    setAnnounce('Export started.');
    announced.current = '';
    setPhase('running');
    try {
      const res = await runExport({
        project: session.store.getProject(),
        library: session.library,
        options,
        support: current,
        signal: controller.signal,
        onProgress: (p) => {
          setProgress(p);
          const key = `${p.stage}:${Math.floor(p.fraction * 10)}`;
          if (key !== announced.current) {
            announced.current = key;
            setAnnounce(`${p.message} ${Math.round(p.fraction * 100)} percent.`);
          }
        },
      });
      setResult(res);
      setPhase('done');
      setAnnounce('Export finished and checked. You can download the file.');
    } catch (err) {
      if (err instanceof ExportCancelledError || controller.signal.aborted) {
        setPhase('setup');
        toast('Export cancelled. Nothing was saved.', { kind: 'info' });
        return;
      }
      setError(describeExportError(err));
      setPhase('error');
    } finally {
      abort.current = null;
    }
  };

  const fileName = result ? exportFileName(project.name, result.extension) : '';

  /* ------------------------------------------------------------------ views */
  let body: ReactNode;
  let footer: ReactNode;

  if (phase === 'running') {
    const p = progress;
    body = (
      <div className="exp exp--running">
        <div className="exp__status">
          <LuLoader size={18} className="spin" aria-hidden="true" />
          <strong>{p?.message ?? 'Working...'}</strong>
        </div>
        <ProgressBar fraction={p?.fraction ?? 0} label="Export progress" />
        <div className="exp__meta">
          <span>{Math.round((p?.fraction ?? 0) * 100)}%</span>
          {p?.frame !== undefined && p.frames ? <span>Frame {p.frame} of {p.frames}</span> : null}
          {p?.etaSeconds !== undefined && p.etaSeconds > 1 ? <span>About {formatDuration(Math.ceil(p.etaSeconds))} left</span> : null}
        </div>
        {options.format === 'webm' && <p className="exp__hint">Recording in real time. Keep this tab visible until it finishes.</p>}
        <p className="exp__hint">Everything is processed on this device. Nothing is uploaded.</p>
      </div>
    );
    footer = (
      <Button variant="danger" onClick={() => abort.current?.abort()}>
        Cancel export
      </Button>
    );
  } else if (phase === 'done' && result) {
    const v = result.verification;
    body = (
      <div className="exp exp--done">
        <div className="notice notice--ok" role="status">
          <LuCircleCheck size={18} aria-hidden="true" />
          <span>
            <strong>Your video is ready.</strong> It was checked after it was made.
          </span>
        </div>
        {previewUrl && v?.level === 'playback' && (
          <video className="exp__preview" src={previewUrl} controls playsInline preload="metadata" aria-label="Preview of exported video" />
        )}
        <dl className="exp__facts">
          <div><dt>File</dt><dd className="mono">{fileName}</dd></div>
          <div><dt>Format</dt><dd>{result.description}</dd></div>
          <div><dt>Size</dt><dd>{result.width}×{result.height} · {result.fps} fps · {formatDuration(result.duration)}</dd></div>
          <div><dt>File size</dt><dd>{formatBytes(result.blob.size)}</dd></div>
          <div><dt>Audio</dt><dd>{result.hasAudio ? 'Included' : 'None (the project has no sound)'}</dd></div>
          <div><dt>Took</dt><dd>{formatDuration(result.elapsed)}</dd></div>
        </dl>
        {v && (
          <p className="exp__check">
            {v.level === 'playback'
              ? `Check passed: the browser opened the file and played a frame${v.measuredDuration ? `, and it reports ${formatDuration(v.measuredDuration)}` : ''}.`
              : `The file's structure is valid. ${v.note ?? 'This browser could not play it back to confirm, so open it once to be sure.'}`}
          </p>
        )}
        {result.warnings.map((w) => (
          <div key={w} className="notice notice--warn" role="note">
            <LuCircleAlert size={16} aria-hidden="true" />
            <span>{w}</span>
          </div>
        ))}
      </div>
    );
    footer = (
      <>
        <Button
          onClick={() => {
            setResult(null);
            setPhase('setup');
          }}
        >
          Export again
        </Button>
        <Button onClick={onClose}>Back to editor</Button>
        <Button variant="primary" onClick={() => downloadBlob(result.blob, fileName)} data-autofocus>
          <LuDownload size={16} aria-hidden="true" /> Download {result.extension.toUpperCase()}
        </Button>
      </>
    );
  } else if (phase === 'error') {
    body = (
      <div className="exp">
        <div className="notice notice--error" role="alert">
          <LuCircleAlert size={18} aria-hidden="true" />
          <span>
            <strong>The export did not finish.</strong> {error}
          </span>
        </div>
        <p className="exp__hint">No file was created. Your project is unchanged.</p>
      </div>
    );
    footer = (
      <>
        <Button onClick={onClose}>Close</Button>
        <Button variant="primary" onClick={() => setPhase('setup')} data-autofocus>
          Back to settings
        </Button>
      </>
    );
  } else {
    body = (
      <div className="exp">
        {duration <= 0 && (
          <div className="notice notice--warn" role="note">
            <LuCircleAlert size={16} aria-hidden="true" />
            <span>There is nothing to export yet. Add a photo, video or text to the timeline first.</span>
          </div>
        )}

        <fieldset className="exp__formats">
          <legend className="field__label">Format</legend>
          {supports === null && <p className="exp__hint">Checking what this browser can export...</p>}
          {supports?.map((s) => {
            const on = options.format === s.format;
            return (
              <label key={s.format} className={`fmt${on ? ' is-on' : ''}${s.available ? '' : ' is-off'}`}>
                <input type="radio" name="format" value={s.format} checked={on} disabled={!s.available} onChange={() => { setAutoNote(null); setOptions((o) => ({ ...o, format: s.format as ExportFormat })); }} />
                <span className="fmt__icon" aria-hidden="true"><LuFilm size={18} /></span>
                <span className="fmt__text">
                  <span className="fmt__name">{s.label}</span>
                  <span className="fmt__method">{s.available ? s.method : s.reason}</span>
                  {s.available && on && s.notes.length > 0 && (
                    <ul className="fmt__notes">
                      {s.notes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  )}
                </span>
                <span className={`fmt__badge${s.available ? '' : ' is-off'}`}>{s.available ? (s.format === 'mp4' ? 'Recommended' : 'Fallback') : 'Unavailable'}</span>
              </label>
            );
          })}
          {supports && !anyAvailable && (
            <div className="notice notice--error" role="alert">
              <LuCircleAlert size={16} aria-hidden="true" />
              <span>This browser cannot export video. Open MotionMint Studio in a current version of Chrome or Edge to export.</span>
            </div>
          )}
          {autoNote && <p className="exp__hint" role="status">{autoNote}</p>}
        </fieldset>

        <div className="exp__grid">
          <label className="field">
            <span className="field__label">Resolution</span>
            <select className="select" value={options.resolution} onChange={(e) => setOptions((o) => ({ ...o, resolution: Number(e.target.value) }))}>
              {RESOLUTIONS.map((r) => (
                <option key={r} value={r}>
                  {resolutionLabel(r)} · {outputSize(project.settings.aspect, r).width}×{outputSize(project.settings.aspect, r).height}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">Frame rate</span>
            <select className="select" value={options.fps} onChange={(e) => setOptions((o) => ({ ...o, fps: Number(e.target.value) as FrameRate }))}>
              {FRAME_RATES.map((f) => (
                <option key={f} value={f}>
                  {f} fps
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span className="field__label" id="exp-quality">Quality</span>
          <Segmented<ExportQuality>
            label="Quality"
            full
            value={options.quality}
            onChange={(quality) => setOptions((o) => ({ ...o, quality }))}
            options={(['draft', 'standard', 'high'] as const).map((q) => ({ value: q, label: QUALITY_LABEL[q] }))}
          />
        </div>

        <p className="exp__summary">
          {size.width}×{size.height} · {options.fps} fps · {formatDuration(duration)} · about {formatBytes(bytes)}
          {options.format === 'webm' && duration > 0 ? ` · takes about ${formatDuration(Math.ceil(duration))} to record` : ''}
        </p>

        {warnings.map((w) => (
          <div key={w} className="notice notice--warn" role="note">
            <LuCircleAlert size={16} aria-hidden="true" />
            <span>{w}</span>
          </div>
        ))}
      </div>
    );
    footer = (
      <>
        <Button onClick={onClose}>Close</Button>
        <Button variant="primary" onClick={() => void start()} disabled={!current?.available || duration <= 0 || tooBig || supports === null} data-autofocus>
          <LuDownload size={16} aria-hidden="true" /> Export {current?.extension.toUpperCase() ?? 'video'}
        </Button>
      </>
    );
  }

  return (
    <Modal title={phase === 'done' ? 'Export finished' : phase === 'running' ? 'Exporting your video' : 'Export video'} onClose={onClose} footer={footer} wide dismissable={phase !== 'running'}>
      {body}
      <span className="sr-only" role="status" aria-live="polite">{announce}</span>
    </Modal>
  );
}
