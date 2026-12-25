import { memo, useMemo, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { LuArrowLeftRight, LuFilm, LuImage, LuLayoutTemplate, LuMusic, LuSticker, LuTriangleAlert, LuType } from 'react-icons/lu';
import { getTransition } from '../../core/presets.ts';
import { getSticker } from '../../core/stickers.ts';
import { collectSnapPoints, isMagnetic, moveClip, snapMove, snapTime, trimClipEnd, trimClipStart } from '../../core/timeline.ts';
import type { Asset, Clip, TrackKind } from '../../core/types.ts';
import { formatDuration, formatTime } from '../../core/util.ts';
import { assetThumb } from '../../media/thumbs.ts';
import { useSession } from '../../state/hooks.ts';
import type { EditorSession } from '../../state/session.ts';
import { headerWidth } from './view.ts';

/** Peak bars for the part of the audio file this clip plays, as one SVG path. */
function waveformPath(peaks: number[], srcIn: number, duration: number, assetDuration: number, widthPx: number): { d: string; bars: number } {
  const n = peaks.length;
  if (!n || assetDuration <= 0) return { d: '', bars: 0 };
  const bars = Math.max(8, Math.min(900, Math.floor(widthPx / 3)));
  const from = (srcIn / assetDuration) * n;
  const span = Math.max(1, Math.min(n, ((srcIn + duration) / assetDuration) * n) - from);
  let d = '';
  for (let i = 0; i < bars; i++) {
    const a = Math.floor(from + (i / bars) * span);
    const b = Math.max(a + 1, Math.floor(from + ((i + 1) / bars) * span));
    let peak = 0;
    for (let k = a; k < Math.min(b, n); k++) peak = Math.max(peak, peaks[k]!);
    const h = Math.max(0.05, peak) * 46;
    d += `M${i + 0.5} ${50 - h}V${50 + h}`;
  }
  return { d, bars };
}

function laneAt(x: number, y: number): string | undefined {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el instanceof HTMLElement && el.classList.contains('tl__lane') && el.dataset.trackId) return el.dataset.trackId;
  }
  return undefined;
}

/**
 * Drag a clip (move, with snapping, edge auto-scroll and track switching) or one of its edges
 * (trim). A bare click only selects. The whole drag is one undo step and Escape puts everything back.
 */
function beginDrag(
  session: EditorSession,
  e: ReactPointerEvent,
  clip: Clip,
  pps: number,
  snapOn: boolean,
  scroller: RefObject<HTMLDivElement | null>,
) {
  if (e.button !== 0) return;
  e.stopPropagation();
  const { store, player } = session;
  store.select(clip.id);
  const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-handle]')?.dataset.handle as 'start' | 'end' | undefined;
  const startX = e.clientX;
  const startY = e.clientY;
  const startScroll = scroller.current?.scrollLeft ?? 0;
  const start0 = clip.start;
  const duration0 = clip.duration;
  const end0 = start0 + duration0;
  // Where on the clip the pointer took hold, so a reorder follows the pointer rather than the clip's middle.
  const grab = (startX - (e.currentTarget as HTMLElement).getBoundingClientRect().left) / pps;
  const points = collectSnapPoints(store.getProject(), { excludeClipId: clip.id, playhead: player.time });
  const threshold = 9 / pps;
  // On a gap-free main track a trim carries the clips after it along, so the video never gets a hole in it.
  const ripple = isMagnetic(store.getProject(), clip.id);
  let started = false;
  let lastX = startX;
  let lastY = startY;
  let lastAlt = e.altKey;
  let raf = 0;

  const apply = () => {
    const scrollDelta = (scroller.current?.scrollLeft ?? startScroll) - startScroll;
    const dx = lastX - startX + scrollDelta;
    const snapping = snapOn && !lastAlt; // hold Alt to move freely
    const dt = dx / pps;
    if (handle === 'start') {
      const t = snapping ? snapTime(start0 + dt, points, threshold).time : start0 + dt;
      store.commit((p) => trimClipStart(p, clip.id, t, { ripple, origin: clip }));
    } else if (handle === 'end') {
      const t = snapping ? snapTime(end0 + dt, points, threshold).time : end0 + dt;
      store.commit((p) => trimClipEnd(p, clip.id, t, { ripple }));
    } else {
      const desired = snapping ? snapMove(start0 + dt, duration0, points, threshold).time : start0 + dt;
      const lane = laneAt(lastX, lastY);
      store.commit((p) => moveClip(p, clip.id, Math.max(0, desired), lane, { anchor: start0 + grab + dt }));
    }
  };

  const tick = () => {
    const el = scroller.current;
    if (started && el) {
      const r = el.getBoundingClientRect();
      const left = r.left + headerWidth(el) + 28;
      const right = r.right - 28;
      let step = 0;
      if (lastX < left) step = -Math.min(26, 2 + (left - lastX) / 4);
      else if (lastX > right) step = Math.min(26, 2 + (lastX - right) / 4);
      if (step) {
        const before = el.scrollLeft;
        el.scrollLeft += step;
        if (el.scrollLeft !== before) apply();
      }
    }
    raf = requestAnimationFrame(tick);
  };

  const move = (ev: PointerEvent) => {
    lastX = ev.clientX;
    lastY = ev.clientY;
    lastAlt = ev.altKey;
    if (!started) {
      if (Math.hypot(lastX - startX, lastY - startY) < 3) return;
      started = true;
      store.beginGesture();
      document.body.classList.add('is-dragging');
      raf = requestAnimationFrame(tick);
    }
    apply();
  };
  const finish = (cancel: boolean) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('keydown', key, true);
    cancelAnimationFrame(raf);
    document.body.classList.remove('is-dragging');
    if (started) {
      if (cancel) store.cancelGesture();
      else store.endGesture();
    }
  };
  const up = () => finish(false);
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      finish(true);
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('keydown', key, true);
}

interface Props {
  clip: Clip;
  trackKind: TrackKind;
  asset?: Asset;
  pps: number;
  selected: boolean;
  snap: boolean;
  missing: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  onEditText?: () => void;
}

const KIND_LABEL: Record<Clip['type'], string> = { video: 'Video clip', image: 'Photo', audio: 'Audio clip', text: 'Text', sticker: 'Sticker' };

function ClipViewImpl({ clip, trackKind, asset, pps, selected, snap, missing, scroller, onEditText }: Props) {
  const session = useSession();
  const width = Math.max(2, clip.duration * pps);
  const visual = clip.type === 'video' || clip.type === 'image';
  const thumb = visual ? assetThumb(asset) : undefined;
  const wave = useMemo(
    () => (clip.type === 'audio' && asset?.peaks ? waveformPath(asset.peaks, clip.srcIn, clip.duration, asset.duration, width) : { d: '', bars: 0 }),
    // width only matters in coarse steps; re-deriving 900 bars on every pixel of zoom would be wasteful
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clip.type, clip.type === 'audio' ? clip.srcIn : 0, clip.duration, asset?.peaks, asset?.duration, Math.round(width / 12)],
  );

  const label = clip.type === 'text' ? clip.text.replace(/\s+/g, ' ').trim() || 'Text' : clip.type === 'sticker' ? getSticker(clip.stickerId).name : (clip.name ?? asset?.name ?? KIND_LABEL[clip.type]);
  const Icon = clip.type === 'video' ? LuFilm : clip.type === 'image' ? LuImage : clip.type === 'audio' ? LuMusic : clip.type === 'text' ? LuType : LuSticker;
  const transition = visual && clip.transitionIn.type !== 'cut' ? clip.transitionIn : null;
  const slot = visual ? clip.slot : undefined;
  const fadeIn = 'fadeIn' in clip ? clip.fadeIn : 0;
  const fadeOut = 'fadeOut' in clip ? clip.fadeOut : 0;

  const style = { left: clip.start * pps, width, '--thumb': thumb ? `url("${thumb}")` : 'none' } as CSSProperties;
  return (
    <div
      className={`clip clip--${clip.type}${selected ? ' is-selected' : ''}${missing ? ' is-missing' : ''}`}
      style={style}
      role="option"
      aria-selected={selected}
      tabIndex={0}
      data-clip-id={clip.id}
      aria-label={`${KIND_LABEL[clip.type]} ${label}, starts at ${formatTime(clip.start)}, lasts ${formatDuration(clip.duration)}${missing ? ', media missing' : ''}${slot ? `, template slot ${slot.label}` : ''} on the ${trackKind} track`}
      onPointerDown={(e) => beginDrag(session, e, clip, pps, snap, scroller)}
      onDoubleClick={() => {
        if (clip.type === 'text') onEditText?.();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          session.store.select(clip.id);
        }
      }}
    >
      {visual && <span className="clip__film" aria-hidden="true" />}
      {clip.type === 'audio' && (
        <>
          {wave.d ? (
            <svg className="clip__wave" viewBox={`0 0 ${wave.bars} 100`} preserveAspectRatio="none" aria-hidden="true">
              <path d={wave.d} stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" fill="none" />
            </svg>
          ) : (
            <span className="clip__flat" aria-hidden="true" />
          )}
          {fadeIn > 0 && <span className="clip__fade clip__fade--in" style={{ width: Math.min(width, fadeIn * pps) }} aria-hidden="true" />}
          {fadeOut > 0 && <span className="clip__fade clip__fade--out" style={{ width: Math.min(width, fadeOut * pps) }} aria-hidden="true" />}
        </>
      )}
      {transition && <span className="clip__trans" style={{ width: Math.min(width, transition.duration * pps) }} data-tip={`${getTransition(transition.type).name} transition, ${transition.duration.toFixed(1)}s`} aria-hidden="true">{width > 40 && transition.duration * pps > 22 ? <LuArrowLeftRight size={12} /> : null}</span>}
      <span className="clip__label">
        <Icon size={13} aria-hidden="true" />
        <span className="clip__text">{label}</span>
        {width > 90 && <span className="clip__dur">{formatDuration(clip.duration)}</span>}
        {slot && <LuLayoutTemplate size={12} aria-hidden="true" className="clip__slot" />}
        {missing && <LuTriangleAlert size={13} aria-hidden="true" className="clip__warn" />}
      </span>
      <span className="clip__handle clip__handle--start" data-handle="start" aria-hidden="true" />
      <span className="clip__handle clip__handle--end" data-handle="end" aria-hidden="true" />
    </div>
  );
}

export const ClipView = memo(ClipViewImpl);
