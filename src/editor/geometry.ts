/** Small 2D helpers for the preview's selection box (hit testing, rotate and scale handles). All pure. */

import { clamp } from '../core/util.ts';

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Degrees, clockwise. */
  rotation: number;
}

const RAD = Math.PI / 180;

export function rotateAround(p: Point, c: Point, deg: number): Point {
  const cos = Math.cos(deg * RAD);
  const sin = Math.sin(deg * RAD);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** True when (x, y) is inside the possibly-rotated box, with `pad` extra pixels all round. */
export function pointInBox(b: Box, x: number, y: number, pad = 0): boolean {
  const local = rotateAround({ x, y }, { x: b.cx, y: b.cy }, -b.rotation);
  return Math.abs(local.x - b.cx) <= b.w / 2 + pad && Math.abs(local.y - b.cy) <= b.h / 2 + pad;
}

/** The four corners in order: top-left, top-right, bottom-right, bottom-left. */
export function corners(b: Box): Point[] {
  const c = { x: b.cx, y: b.cy };
  const hw = b.w / 2;
  const hh = b.h / 2;
  return [
    { x: c.x - hw, y: c.y - hh },
    { x: c.x + hw, y: c.y - hh },
    { x: c.x + hw, y: c.y + hh },
    { x: c.x - hw, y: c.y + hh },
  ].map((p) => rotateAround(p, c, b.rotation));
}

/** Angle of `to` as seen from `from`, in degrees clockwise from straight up. */
export function angleFromUp(from: Point, to: Point): number {
  return Math.atan2(to.x - from.x, -(to.y - from.y)) / RAD;
}

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

/** Snaps to multiples of `step` when within `tolerance` degrees of one. */
export function snapAngle(deg: number, step = 15, tolerance = 4): number {
  const nearest = Math.round(deg / step) * step;
  return Math.abs(deg - nearest) <= tolerance ? nearest + 0 : deg; // "+ 0" turns -0 into 0
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The part of the preview that can actually be reached, in the same pixels as the box. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface HandleLayout {
  /** Scale handles: top-left, top-right, bottom-right, bottom-left. */
  corners: Point[];
  /** Centre of the rotate knob. */
  knob: Point;
  /** The line joining the middle of the top edge to the knob (`angle` is clockwise from straight up); null when the knob has no room outside the box. */
  stem: { from: Point; length: number; angle: number } | null;
}

/** How far beyond the top edge the rotate knob normally sits (centre to edge), in pixels. */
export const KNOB_GAP = 34;
const KNOB_RADIUS = 8;

/**
 * Where to draw the scale handles and the rotate knob. They normally sit on the box, but a layer that
 * fills the picture (or is bigger than it) would push them outside the visible area, where they cannot
 * be reached, so every handle is pulled back inside `area` (less an inset for its own size).
 */
export function layoutHandles(b: Box, area: Area, cornerInset = 10, knobInset = 12): HandleLayout {
  const centre = { x: b.cx, y: b.cy };
  const pin = (p: Point, inset: number): Point => ({
    x: area.right - area.left > inset * 2 ? clamp(p.x, area.left + inset, area.right - inset) : (area.left + area.right) / 2,
    y: area.bottom - area.top > inset * 2 ? clamp(p.y, area.top + inset, area.bottom - inset) : (area.top + area.bottom) / 2,
  });
  const knob = pin(rotateAround({ x: b.cx, y: b.cy - b.h / 2 - KNOB_GAP }, centre, b.rotation), knobInset);
  const edge = rotateAround({ x: b.cx, y: b.cy - b.h / 2 }, centre, b.rotation);
  const reach = distance(edge, knob);
  // How far the knob stands out from the top edge, measured along the box's own "up".
  const rad = b.rotation * RAD;
  const outward = (knob.x - edge.x) * Math.sin(rad) - (knob.y - edge.y) * Math.cos(rad);
  return {
    corners: corners(b).map((p) => pin(p, cornerInset)),
    knob,
    stem: outward > KNOB_RADIUS + 4 ? { from: edge, length: reach - KNOB_RADIUS, angle: angleFromUp(edge, knob) } : null,
  };
}
