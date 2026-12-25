import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { getProjectDuration } from '../../core/project.ts';
import { clamp } from '../../core/util.ts';
import type { EditorSession } from '../../state/session.ts';

export { rulerLabel, rulerStep, rulerTicks, type Tick } from './ruler.ts';

/** Default width of the sticky track-name column (narrow screens use a slimmer one; see headerWidth). */
export const HEADER_W = 164;

/** The real width of the sticky track-name column, which the stylesheet changes with screen size. */
export function headerWidth(scroller: HTMLElement | null): number {
  return scroller?.querySelector<HTMLElement>('.tl__corner')?.offsetWidth || HEADER_W;
}
export const MIN_PPS = 6;
export const MAX_PPS = 480;
export const DEFAULT_PPS = 64;
/** "Fit" never zooms further than this, so a two-second project is not stretched across the whole screen. */
export const FIT_MAX_PPS = 140;

export interface TimelineView {
  /** Pixels per second. */
  pps: number;
  snap: boolean;
  setSnap: (on: boolean) => void;
  scroller: RefObject<HTMLDivElement | null>;
  setZoom: (pps: number, anchorTime?: number) => void;
  zoom: (direction: 1 | -1) => void;
  /** Zoom so the whole project fits the visible width. */
  fit: () => void;
}

/** Zoom, snapping and scroll for the timeline. Zooming keeps the playhead (or the middle of the view) where it is on screen. */
export function useTimelineView(session: EditorSession): TimelineView {
  const [pps, setPps] = useState(DEFAULT_PPS);
  const [snap, setSnap] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const current = useRef(pps);
  current.current = pps;
  const pendingScroll = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (pendingScroll.current !== null && scroller.current) {
      scroller.current.scrollLeft = pendingScroll.current;
      pendingScroll.current = null;
    }
  }, [pps]);

  const setZoom = useCallback(
    (next: number, anchorTime?: number) => {
      const value = clamp(next, MIN_PPS, MAX_PPS);
      const old = current.current;
      if (value === old) return;
      const el = scroller.current;
      if (el) {
        const viewport = el.clientWidth - headerWidth(el);
        const head = session.player.time;
        const headVisible = head * old >= el.scrollLeft && head * old <= el.scrollLeft + viewport;
        const anchor = anchorTime ?? (headVisible ? head : (el.scrollLeft + viewport / 2) / old);
        pendingScroll.current = Math.max(0, anchor * value - (anchor * old - el.scrollLeft));
      }
      setPps(value);
    },
    [session],
  );

  const zoom = useCallback((direction: 1 | -1) => setZoom(current.current * (direction > 0 ? 1.4 : 1 / 1.4)), [setZoom]);

  const fit = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const seconds = Math.max(getProjectDuration(session.store.getProject()), 1);
    const value = clamp((el.clientWidth - headerWidth(el) - 36) / seconds, MIN_PPS, FIT_MAX_PPS);
    if (value === current.current) el.scrollLeft = 0;
    else {
      pendingScroll.current = 0;
      setPps(value);
    }
  }, [session]);

  return useMemo(() => ({ pps, snap, setSnap, scroller, setZoom, zoom, fit }), [pps, snap, setZoom, zoom, fit]);
}
