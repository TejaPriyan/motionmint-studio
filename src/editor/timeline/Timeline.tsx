import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import {
  LuAlignStartHorizontal,
  LuAudioLines,
  LuCopy,
  LuEye,
  LuEyeOff,
  LuFilm,
  LuMagnet,
  LuScan,
  LuScissors,
  LuTrash2,
  LuType,
  LuVolume2,
  LuVolumeX,
  LuZoomIn,
  LuZoomOut,
} from 'react-icons/lu';
import { getProjectDuration } from '../../core/project.ts';
import { addTrack, canRemoveTrack, closeGaps, isContiguous, mainVideoTrack, removeTrack, sortedClips, updateTrack } from '../../core/timeline.ts';
import type { Asset, AssetKind, Track, TrackKind } from '../../core/types.ts';
import { clamp, formatTime } from '../../core/util.ts';
import { addAssetAt, deleteSelected, duplicateSelected, splitSelected } from '../../state/actions.ts';
import { useMediaVersion, usePlayerTime, usePlaying, useProject, useSelectedId, useSession } from '../../state/hooks.ts';
import type { EditorSession } from '../../state/session.ts';
import { IconButton } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { ASSET_DRAG_TYPE } from '../dnd.ts';
import { useImport } from '../useImport.ts';
import { ClipView } from './ClipView.tsx';
import { headerWidth, MAX_PPS, MIN_PPS, rulerTicks, type TimelineView } from './view.ts';

const KIND_ICON = { video: LuFilm, overlay: LuType, audio: LuAudioLines } as const;
const KIND_NOUN: Record<TrackKind, string> = { video: 'Video track', overlay: 'Text and sticker track', audio: 'Audio track' };
const ACCEPTS: Record<TrackKind, AssetKind[]> = { video: ['image', 'video'], overlay: [], audio: ['audio'] };

/* --------------------------------------------------------------- helpers */

/** Width of an element, kept up to date. */
function useElementSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Horizontal scroll position, updated at most once per frame. */
function useScrollLeft(ref: RefObject<HTMLElement | null>): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const on = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setLeft(el.scrollLeft);
      });
    };
    el.addEventListener('scroll', on, { passive: true });
    return () => {
      el.removeEventListener('scroll', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ref]);
  return left;
}

/**
 * Press on the ruler or on empty track space to move the playhead; drag to
 * scrub. Dragging past either edge scrolls the timeline so long projects can
 * be scrubbed when zoomed in.
 */
function startScrub(session: EditorSession, view: TimelineView, scrubbing: { current: boolean }, e: ReactPointerEvent<HTMLElement>, surface: HTMLElement) {
  if (e.button !== 0) return;
  const { player, store } = session;
  const fps = store.getProject().settings.fps;
  const pps = view.pps;
  let lastX = e.clientX;
  let raf = 0;
  player.pause();
  scrubbing.current = true;

  const seek = () => {
    const x = lastX - surface.getBoundingClientRect().left;
    const t = Math.max(0, x / pps);
    player.seek(Math.round(t * fps) / fps);
  };
  const tick = () => {
    const el = view.scroller.current;
    if (el) {
      const r = el.getBoundingClientRect();
      const left = r.left + headerWidth(el) + 28;
      const right = r.right - 28;
      let dx = 0;
      if (lastX < left) dx = -Math.min(28, 2 + (left - lastX) / 4);
      else if (lastX > right) dx = Math.min(28, 2 + (lastX - right) / 4);
      if (dx) {
        el.scrollLeft += dx;
        seek();
      }
    }
    raf = requestAnimationFrame(tick);
  };
  const move = (ev: PointerEvent) => {
    lastX = ev.clientX;
    seek();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    cancelAnimationFrame(raf);
    scrubbing.current = false;
    document.body.classList.remove('is-scrubbing');
  };
  document.body.classList.add('is-scrubbing');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  seek();
  raf = requestAnimationFrame(tick);
}

/* -------------------------------------------------------------- playhead */

/** The flag in the ruler. Also keeps the playhead on screen while the project plays. */
function PlayheadFlag({ view, scrubbing }: { view: TimelineView; scrubbing: { current: boolean } }) {
  const time = usePlayerTime();
  const playing = usePlaying();
  const { pps, scroller } = view;
  useEffect(() => {
    const el = scroller.current;
    if (!el || scrubbing.current) return;
    const viewport = el.clientWidth - headerWidth(el);
    const x = time * pps;
    // While playing, only follow the playhead forwards (so scrolling ahead to look is not fought) and catch a restart from 0.
    if (x < el.scrollLeft) {
      if (!playing || time < 0.1) el.scrollLeft = Math.max(0, x - viewport * 0.2);
    } else if (x > el.scrollLeft + viewport - 16) {
      el.scrollLeft = playing ? x - viewport * 0.15 : x - viewport * 0.5;
    }
  }, [time, playing, pps, scroller, scrubbing]);
  return (
    <div className="tl__flag" style={{ transform: `translateX(${time * pps}px)` }} aria-hidden="true">
      <span className="tl__flagHead" />
    </div>
  );
}

function PlayheadLine({ pps }: { pps: number }) {
  const time = usePlayerTime();
  return <div className="tl__line" style={{ transform: `translateX(${time * pps}px)` }} aria-hidden="true" />;
}

/* ----------------------------------------------------------------- ruler */

function Ruler({ view, scrubbing, width, scrollLeft, viewportW }: { view: TimelineView; scrubbing: { current: boolean }; width: number; scrollLeft: number; viewportW: number }) {
  const session = useSession();
  const track = useRef<HTMLDivElement>(null);
  const { pps } = view;
  const ticks = useMemo(() => rulerTicks(scrollLeft / pps - 1, (scrollLeft + viewportW) / pps + 1, pps), [scrollLeft, viewportW, pps]);
  return (
    <div className="tl__ruler">
      <div className="tl__corner" aria-hidden="true" />
      <div
        ref={track}
        className="tl__rulerTrack"
        style={{ width }}
        onPointerDown={(e) => {
          e.preventDefault();
          if (track.current) startScrub(session, view, scrubbing, e, track.current);
        }}
        aria-hidden="true"
      >
        {ticks.map((t) => (
          <span key={t.time} className={`tl__tick${t.major ? ' is-major' : ''}`} style={{ left: t.time * pps }}>
            {t.label && <span className="tl__tickLabel">{t.label}</span>}
          </span>
        ))}
        <PlayheadFlag view={view} scrubbing={scrubbing} />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- tracks */

interface RowProps {
  track: Track;
  pps: number;
  snap: boolean;
  width: number;
  selectedId: string | null;
  assets: Map<string, Asset>;
  missing: ReadonlySet<string>;
  view: TimelineView;
  scrubbing: { current: boolean };
  /** Whether the track can be deleted (a project always keeps one video track). */
  removable: boolean;
  /** Show the "drop media here" hint (empty project, main video track). */
  hint: boolean;
  onDropFiles: (track: Track, at: number, files: File[]) => void;
  onEditText?: () => void;
}

function TrackRow({ track, pps, snap, width, selectedId, assets, missing, view, scrubbing, removable, hint, onDropFiles, onEditText }: RowProps) {
  const session = useSession();
  const { store } = session;
  const { toast, confirm } = useFeedback();
  const lane = useRef<HTMLDivElement>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const Icon = KIND_ICON[track.kind];
  const label = track.name || KIND_NOUN[track.kind];

  const timeAt = (clientX: number) => Math.max(0, (clientX - (lane.current?.getBoundingClientRect().left ?? 0)) / pps);

  const accepts = (e: DragEvent) => {
    const types = Array.from(e.dataTransfer.types);
    if (track.kind === 'overlay') return false;
    return types.includes(ASSET_DRAG_TYPE) || types.includes('Files');
  };

  const onDragOver = (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropAt(timeAt(e.clientX));
  };

  const onDrop = (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const at = timeAt(e.clientX);
    setDropAt(null);
    const assetId = e.dataTransfer.getData(ASSET_DRAG_TYPE);
    if (assetId) {
      const res = addAssetAt(session, assetId, track.id, at);
      if (!res.ok && res.message) toast(res.message, { kind: 'error' });
      return;
    }
    const files = Array.from(e.dataTransfer.files);
    if (files.length) onDropFiles(track, at, files);
  };

  return (
    <div className={`tl__row tl__row--${track.kind}`}>
      <div className="tl__head">
        <span className="tl__kind" aria-hidden="true">
          <Icon size={14} />
        </span>
        <span className="tl__name" data-tip={label}>
          {label}
        </span>
        <span className="tl__ctl">
          {track.kind === 'audio' ? (
            <IconButton small label={track.muted ? `Unmute ${label}` : `Mute ${label}`} active={track.muted} onClick={() => store.commit((p) => updateTrack(p, track.id, { muted: !track.muted }))}>
              {track.muted ? <LuVolumeX size={14} aria-hidden="true" /> : <LuVolume2 size={14} aria-hidden="true" />}
            </IconButton>
          ) : (
            <>
              <IconButton small label={track.hidden ? `Show ${label}` : `Hide ${label}`} active={track.hidden} onClick={() => store.commit((p) => updateTrack(p, track.id, { hidden: !track.hidden }))}>
                {track.hidden ? <LuEyeOff size={14} aria-hidden="true" /> : <LuEye size={14} aria-hidden="true" />}
              </IconButton>
              {track.kind === 'video' && (
                <IconButton small label={track.muted ? `Unmute sound of ${label}` : `Mute sound of ${label}`} active={track.muted} onClick={() => store.commit((p) => updateTrack(p, track.id, { muted: !track.muted }))}>
                  {track.muted ? <LuVolumeX size={14} aria-hidden="true" /> : <LuVolume2 size={14} aria-hidden="true" />}
                </IconButton>
              )}
            </>
          )}
          {removable && (
            <IconButton
              small
              className="tl__remove"
              label={`Remove ${label}`}
              onClick={async () => {
                const n = track.clips.length;
                if (n > 0) {
                  const ok = await confirm({
                    title: 'Remove this track?',
                    body: `${label} has ${n} ${n === 1 ? 'clip' : 'clips'}. They will be removed with it. You can undo this.`,
                    confirmLabel: 'Remove track',
                    danger: true,
                  });
                  if (!ok) return;
                }
                store.commit((p) => removeTrack(p, track.id), { select: n > 0 ? null : undefined });
              }}
            >
              <LuTrash2 size={14} aria-hidden="true" />
            </IconButton>
          )}
        </span>
      </div>
      <div
        ref={lane}
        className={`tl__lane${track.hidden ? ' is-hidden' : ''}${track.muted ? ' is-muted' : ''}${dropAt !== null ? ' is-drop' : ''}`}
        style={{ width }}
        role="listbox"
        aria-label={`${label}, clips`}
        aria-orientation="horizontal"
        data-track-id={track.id}
        data-track-kind={track.kind}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('tl__hint')) return;
          store.select(null);
          if (lane.current) startScrub(session, view, scrubbing, e, lane.current);
        }}
        onDragOver={onDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
        }}
        onDrop={onDrop}
      >
        {track.clips.map((clip) => {
          const asset = 'assetId' in clip ? assets.get(clip.assetId) : undefined;
          return <ClipView key={clip.id} clip={clip} trackKind={track.kind} asset={asset} pps={pps} snap={snap} selected={clip.id === selectedId} missing={'assetId' in clip && missing.has(clip.assetId)} scroller={view.scroller} onEditText={onEditText} />;
        })}
        {hint && (
          <span className="tl__hint">
            Drop photos or videos here, or add them from <strong>Media</strong>
          </span>
        )}
        {dropAt !== null && <span className="tl__drop" style={{ left: dropAt * pps }} aria-hidden="true" />}
      </div>
    </div>
  );
}

const TrackRowMemo = memo(TrackRow);

/* ---------------------------------------------------------------- toolbar */

function Toolbar({ view }: { view: TimelineView }) {
  const session = useSession();
  const project = useProject();
  const { toast } = useFeedback();
  const selectedId = useSelectedId();
  const run = (res: { ok: boolean; message?: string }) => {
    if (res.message) toast(res.message, { kind: res.ok ? 'info' : 'error' });
  };
  const main = mainVideoTrack(project);
  const mainHasGaps = !!main && main.clips.length > 0 && (!isContiguous(main) || (sortedClips(main)[0]?.start ?? 0) > 0.01);
  // Zoom slider on a log scale so each step feels the same at every zoom level.
  const logMin = Math.log(MIN_PPS);
  const logMax = Math.log(MAX_PPS);
  const sliderValue = Math.round(((Math.log(view.pps) - logMin) / (logMax - logMin)) * 1000);
  return (
    <div className="tl__bar" role="toolbar" aria-label="Timeline tools">
      <div className="tl__group">
        <IconButton label="Split at playhead (S)" onClick={() => run(splitSelected(session))}>
          <LuScissors size={17} aria-hidden="true" />
        </IconButton>
        <IconButton label="Duplicate clip (Ctrl/Cmd+D)" disabled={!selectedId} onClick={() => run(duplicateSelected(session))}>
          <LuCopy size={17} aria-hidden="true" />
        </IconButton>
        <IconButton label="Delete clip (Delete)" disabled={!selectedId} onClick={() => run(deleteSelected(session))}>
          <LuTrash2 size={17} aria-hidden="true" />
        </IconButton>
      </div>
      <span className="tl__sep" aria-hidden="true" />
      <IconButton label={view.snap ? 'Snapping is on. Hold Alt while dragging to move freely' : 'Snapping is off'} active={view.snap} onClick={() => view.setSnap(!view.snap)}>
        <LuMagnet size={17} aria-hidden="true" />
      </IconButton>
      {mainHasGaps && main && (
        <IconButton
          label="Close gaps on main video track"
          onClick={() => {
            session.store.commit((p) => closeGaps(p, main.id));
            toast('Closed gaps on the main video track.', { kind: 'ok' });
          }}
        >
          <LuAlignStartHorizontal size={17} aria-hidden="true" />
        </IconButton>
      )}
      <span className="tl__spacer" />
      <div className="tl__group tl__zoomGroup">
        <IconButton label="Zoom out (−)" onClick={() => view.zoom(-1)} disabled={view.pps <= MIN_PPS}>
          <LuZoomOut size={17} aria-hidden="true" />
        </IconButton>
        <input
          className="tl__zoom"
          type="range"
          min={0}
          max={1000}
          step={1}
          value={sliderValue}
          aria-label="Timeline zoom"
          onChange={(e) => view.setZoom(Math.exp(logMin + (Number(e.target.value) / 1000) * (logMax - logMin)))}
        />
        <IconButton label="Zoom in (+)" onClick={() => view.zoom(1)} disabled={view.pps >= MAX_PPS}>
          <LuZoomIn size={17} aria-hidden="true" />
        </IconButton>
        <IconButton label="Fit the whole project (0)" onClick={() => view.fit()}>
          <LuScan size={17} aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- timeline */

export function Timeline({ view, onEditText }: { view: TimelineView; onEditText?: () => void }) {
  const session = useSession();
  const { store } = session;
  const project = useProject();
  const selectedId = useSelectedId();
  useMediaVersion();
  const scrubbing = useRef(false);
  const scrollEl = view.scroller;
  const size = useElementSize(scrollEl);
  const scrollLeft = useScrollLeft(scrollEl);
  const { pps } = view;

  const assets = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);
  const missing = session.library.missingIds();
  const missingKey = [...missing].sort().join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const missingSet = useMemo(() => new Set(missing), [missingKey]);

  const head = headerWidth(scrollEl.current);
  const viewportW = Math.max(0, size.w - head);
  const duration = getProjectDuration(project);
  const width = Math.max(duration * pps + Math.max(240, viewportW * 0.4), viewportW);
  const noClips = duration === 0;
  const mainId = [...project.tracks].reverse().find((t) => t.kind === 'video')?.id;
  const importer = useImport();
  const { toast } = useFeedback();

  /** Files dropped from the desktop onto a lane: import them, then lay them end to end from the drop point. */
  const dropFiles = useCallback(
    async (track: Track, at: number, files: File[]) => {
      const imported = await importer.run(files, { allowed: ACCEPTS[track.kind], addToTimeline: false });
      let cursor = at;
      for (const asset of imported) {
        const res = addAssetAt(session, asset.id, track.id, cursor);
        if (!res.ok) {
          if (res.message) toast(res.message, { kind: 'error' });
          break;
        }
        cursor = res.end ?? cursor;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, importer.run, toast],
  );

  // Ctrl/Cmd + wheel (and trackpad pinch) zooms around the pointer. This needs a non-passive listener.
  useEffect(() => {
    const el = scrollEl.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left - headerWidth(el) + el.scrollLeft;
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
      view.setZoom(view.pps * factor, Math.max(0, x / view.pps));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scrollEl, view]);

  const add = useCallback((kind: TrackKind) => store.commit((p) => addTrack(p, kind).project), [store]);

  return (
    <section className="tl" aria-label="Timeline">
      <Toolbar view={view} />
      <div className="tl__scroll" ref={scrollEl} tabIndex={-1}>
        <div className="tl__content" style={{ width: head + width }}>
          <Ruler view={view} scrubbing={scrubbing} width={width} scrollLeft={scrollLeft} viewportW={viewportW} />
          <div className="tl__body">
            {project.tracks.map((track) => (
              <TrackRowMemo
                key={track.id}
                track={track}
                pps={pps}
                snap={view.snap}
                width={width}
                selectedId={selectedId}
                assets={assets}
                missing={missingSet}
                view={view}
                scrubbing={scrubbing}
                removable={canRemoveTrack(project, track.id)}
                hint={noClips && track.id === mainId}
                onDropFiles={dropFiles}
                onEditText={onEditText}
              />
            ))}
            <div className="tl__row tl__row--add">
              <div className="tl__head">
                <span className="tl__name tl__addLabel" id="tl-add-label">
                  Add
                </span>
                <span className="tl__ctl" role="group" aria-labelledby="tl-add-label">
                  <IconButton small label="Add a video layer" onClick={() => add('video')}>
                    <LuFilm size={14} aria-hidden="true" />
                  </IconButton>
                  <IconButton small label="Add a text and sticker track" onClick={() => add('overlay')}>
                    <LuType size={14} aria-hidden="true" />
                  </IconButton>
                  <IconButton small label="Add an audio track" onClick={() => add('audio')}>
                    <LuAudioLines size={14} aria-hidden="true" />
                  </IconButton>
                </span>
              </div>
            </div>
            <div className="tl__lineWrap" aria-hidden="true">
              <PlayheadLine pps={pps} />
            </div>
          </div>
        </div>
      </div>
      <TimeReadout />
    </section>
  );
}

/** Screen-reader friendly current time, announced politely when it changes while paused. */
function TimeReadout() {
  const time = usePlayerTime();
  const playing = usePlaying();
  return (
    <span className="sr-only" role="status" aria-live="polite">
      {playing ? '' : `Playhead at ${formatTime(clamp(time, 0, 36000))}`}
    </span>
  );
}
