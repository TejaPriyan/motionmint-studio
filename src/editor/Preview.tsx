import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { LuFilePlus } from 'react-icons/lu';
import { getAspect } from '../core/constants.ts';
import { clipEnd, getProjectDuration } from '../core/project.ts';
import { patchClip } from '../core/timeline.ts';
import type { Clip, Project, StickerClip, TextClip, VisualClip } from '../core/types.ts';
import { clamp } from '../core/util.ts';
import { clipBounds } from '../engine/compositor.ts';
import type { EditorSession } from '../state/session.ts';
import { usePlayerTime, usePlaying, useProject, useSelectedClip, useSession } from '../state/hooks.ts';
import { Button } from '../ui/controls.tsx';
import { angleFromUp, distance, layoutHandles, normalizeAngle, pointInBox, snapAngle } from './geometry.ts';
import { useFitBox, type FitBox } from './useFitBox.ts';

type Layered = VisualClip | TextClip | StickerClip;
type Mode = 'move' | 'scale' | 'rotate';

interface DragFeedback {
  snapX: boolean;
  snapY: boolean;
  hud: string | null;
}

const isLayered = (c: Clip): c is Layered => c.type === 'video' || c.type === 'image' || c.type === 'text' || c.type === 'sticker';
const isActive = (c: Clip, t: number) => t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6;
/** Matches Player.renderNow() so the last frame at playback end stays selectable and editable. */
const renderTime = (project: Project, t: number) => clamp(t, 0, Math.max(0, getProjectDuration(project) - 0.001));

/** Topmost layered clip under a point (canvas pixels) at time t. */
function hitTest(project: Project, t: number, W: number, H: number, x: number, y: number): Layered | undefined {
  for (const track of project.tracks) {
    if (track.kind === 'audio' || track.hidden) continue;
    for (const clip of track.clips) {
      if (!isLayered(clip) || !isActive(clip, t)) continue;
      if (pointInBox(clipBounds(project, clip, W, H), x, y, 4)) return clip;
    }
  }
  return undefined;
}

/**
 * Drag, scale or rotate a layer from the preview. Positions are stored as
 * fractions of the canvas, so the same edit looks right at every output size.
 * The whole drag is one undo step, and Escape abandons it.
 */
function startGesture(
  session: EditorSession,
  frame: HTMLElement,
  e: ReactPointerEvent,
  mode: Mode,
  clipId: string,
  onFeedback: (fb: DragFeedback | null) => void,
) {
  const rect = frame.getBoundingClientRect();
  const rs = session.player.getRenderSize();
  const { store } = session;
  const target = store.getProject().tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
  if (!target || !isLayered(target) || !rs.width) return;
  e.preventDefault();
  e.stopPropagation();
  const k = rect.width / rs.width;
  const t0 = { ...target.transform };
  const bounds = clipBounds(store.getProject(), target, rs.width, rs.height);
  const center = { x: rect.left + bounds.cx * k, y: rect.top + bounds.cy * k };
  const from = { x: e.clientX, y: e.clientY };
  const startAngle = angleFromUp(center, from);
  const startDist = Math.max(8, distance(center, from));
  store.beginGesture();
  const move = (ev: PointerEvent) => {
    const to = { x: ev.clientX, y: ev.clientY };
    let transform = t0;
    if (mode === 'move') {
      const nx = t0.x + (to.x - from.x) / rect.width;
      const ny = t0.y + (to.y - from.y) / rect.height;
      const snapX = !ev.altKey && Math.abs(nx) < 0.015;
      const snapY = !ev.altKey && Math.abs(ny) < 0.015;
      transform = { ...t0, x: snapX ? 0 : nx, y: snapY ? 0 : ny };
      onFeedback({ snapX, snapY, hud: null });
    } else if (mode === 'scale') {
      const scale = clamp(t0.scale * (distance(center, to) / startDist), 0.05, 8);
      transform = { ...t0, scale };
      onFeedback({ snapX: false, snapY: false, hud: `${Math.round(scale * 100)}%` });
    } else {
      const raw = t0.rotation + (angleFromUp(center, to) - startAngle);
      const rotation = normalizeAngle(ev.shiftKey ? Math.round(raw / 15) * 15 : snapAngle(raw, 15, 3));
      transform = { ...t0, rotation };
      onFeedback({ snapX: false, snapY: false, hud: `${Math.round(rotation)}°` });
    }
    store.commit((p) => patchClip(p, clipId, { transform }));
  };
  const finish = (cancel: boolean) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('keydown', key, true);
    onFeedback(null);
    if (cancel) store.cancelGesture();
    else store.endGesture();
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

const CORNERS = ['tl', 'tr', 'br', 'bl'] as const;

/**
 * The selection box plus its handles. The handles are drawn beside the box, not inside it, so they can be
 * pulled back into the visible stage: a layer that fills the picture or runs past it would otherwise put
 * the corner handles and the rotate knob where the stage clips them away.
 */
function Overlay({
  box,
  frame,
  onFeedback,
  onEditText,
}: {
  box: FitBox;
  frame: RefObject<HTMLDivElement | null>;
  onFeedback: (fb: DragFeedback | null) => void;
  onEditText?: () => void;
}) {
  const session = useSession();
  const project = useProject();
  const selected = useSelectedClip();
  const t = renderTime(project, usePlayerTime());
  const clip = selected?.clip;
  if (!clip || !isLayered(clip) || !isActive(clip, t) || selected.track.hidden) return null;
  const rs = session.player.getRenderSize();
  if (!rs.width) return null;
  const k = box.w / rs.width;
  const b = clipBounds(project, clip, rs.width, rs.height);
  const px = { cx: b.cx * k, cy: b.cy * k, w: b.w * k, h: b.h * k, rotation: b.rotation };
  const roomX = Math.max(0, (box.cw - box.w) / 2);
  const roomY = Math.max(0, (box.ch - box.h) / 2);
  const { corners, knob, stem } = layoutHandles(px, { left: -roomX, top: -roomY, right: box.w + roomX, bottom: box.h + roomY });
  const begin = (e: ReactPointerEvent, mode: Mode) => {
    if (frame.current) startGesture(session, frame.current, e, mode, clip.id, onFeedback);
  };
  return (
    <>
      <div
        className="sel"
        style={{ left: px.cx, top: px.cy, width: px.w, height: px.h, transform: `translate(-50%, -50%) rotate(${px.rotation}deg)` }}
        onPointerDown={(e) => begin(e, 'move')}
        onDoubleClick={() => {
          if (clip.type === 'text') onEditText?.();
        }}
      />
      {stem && <span className="sel__stem" style={{ left: stem.from.x, top: stem.from.y - stem.length, height: stem.length, transform: `rotate(${stem.angle}deg)` }} aria-hidden="true" />}
      {CORNERS.map((c, i) => (
        <span key={c} className={`sel__h sel__h--${c}`} style={{ left: corners[i]!.x, top: corners[i]!.y }} onPointerDown={(e) => begin(e, 'scale')} aria-hidden="true" />
      ))}
      <span className="sel__rot" style={{ left: knob.x, top: knob.y }} onPointerDown={(e) => begin(e, 'rotate')} aria-hidden="true" />
    </>
  );
}

/** Hides the selection box during playback without re-rendering every frame. */
function OverlayGate(props: { box: FitBox; frame: RefObject<HTMLDivElement | null>; onFeedback: (fb: DragFeedback | null) => void; onEditText?: () => void }) {
  const playing = usePlaying();
  return playing ? null : <Overlay {...props} />;
}

export function Preview({ onAddMedia, onEditText }: { onAddMedia: () => void; onEditText?: () => void }) {
  const session = useSession();
  const project = useProject();
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [feedback, setFeedback] = useState<DragFeedback | null>(null);
  const aspect = getAspect(project.settings.aspect);
  const box = useFitBox(stage, aspect.w / aspect.h, 10);
  const empty = getProjectDuration(project) <= 0;

  useEffect(() => {
    session.player.attachCanvas(canvas.current);
    return () => session.player.attachCanvas(null);
  }, [session]);
  useEffect(() => {
    session.player.resize();
  }, [session, box.w, box.h, project.settings.aspect]);

  /** Click selects the topmost layer under the pointer (and starts dragging it); clicking nothing deselects. */
  function pick(e: ReactPointerEvent) {
    const el = frame.current;
    const rs = session.player.getRenderSize();
    if (!el || !rs.width || (e.target as HTMLElement).closest('.sel, .sel__h, .sel__rot, .stage__empty')) return;
    const rect = el.getBoundingClientRect();
    const k = rect.width / rs.width;
    const cur = session.store.getProject();
    const t = renderTime(cur, session.player.time);
    const hit = hitTest(cur, t, rs.width, rs.height, (e.clientX - rect.left) / k, (e.clientY - rect.top) / k);
    session.store.select(hit?.id ?? null);
    if (hit && !session.player.playing) startGesture(session, el, e, 'move', hit.id, setFeedback);
  }

  return (
    <div className="stage" ref={stage}>
      <div className="stage__frame" ref={frame} style={{ width: box.w || undefined, height: box.h || undefined }} onPointerDown={pick}>
        <canvas ref={canvas} className="stage__canvas" role="img" aria-label={`Preview, ${aspect.label}`} />
        {feedback?.snapX && <span className="stage__guide stage__guide--v" aria-hidden="true" />}
        {feedback?.snapY && <span className="stage__guide stage__guide--h" aria-hidden="true" />}
        {feedback?.hud && <span className="stage__hud mono" aria-hidden="true">{feedback.hud}</span>}
        {box.w > 0 && <OverlayGate box={box} frame={frame} onFeedback={setFeedback} onEditText={onEditText} />}
        {empty && (
          <div className="stage__empty">
            <strong>This project is empty</strong>
            <span>Add photos, clips or audio, or drop files anywhere here.</span>
            <Button variant="primary" small onClick={onAddMedia}>
              <LuFilePlus size={16} aria-hidden="true" />
              Add media
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
