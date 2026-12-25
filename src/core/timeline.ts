/**
 * Pure timeline operations. Every function takes a Project and returns a NEW
 * Project (structural sharing), never mutating its input, which is what makes
 * undo/redo and React rendering cheap and predictable.
 */
import { EPS, MAX_PROJECT_SECONDS, MIN_CLIP } from './constants.ts';
import {
  clipEnd,
  createTrack,
  findClip,
  getAsset,
  getTrack,
  isSourceLimited,
  trackAccepts,
  trackKindFor,
} from './project.ts';
import {
  isMediaClip,
  isVisualClip,
  type Asset,
  type Clip,
  type Project,
  type Track,
  type TrackKind,
  type VisualClip,
} from './types.ts';
import { clamp, round3, uid } from './util.ts';

/* -------------------------------------------------------------- helpers */

export function mapTrack(p: Project, trackId: string, fn: (t: Track) => Track): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? fn(t) : t)) };
}

const byStart = (a: Clip, b: Clip) => a.start - b.start;

export function sortedClips(track: Track): Clip[] {
  return [...track.clips].sort(byStart);
}

function withClips(track: Track, clips: Clip[]): Track {
  return { ...track, clips: [...clips].sort(byStart) };
}

/** Replace one clip (wherever it lives) with `next`, keeping track order sorted. */
function replaceClip(p: Project, next: Clip): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) =>
      t.clips.some((c) => c.id === next.id) ? withClips(t, t.clips.map((c) => (c.id === next.id ? next : c))) : t,
    ),
  };
}

/* -------------------------------------------------------------- snapping */

export interface SnapResult {
  time: number;
  snapped: boolean;
}

export function snapTime(time: number, points: number[], threshold: number): SnapResult {
  let best: number | undefined;
  let bestDist = threshold;
  for (const pt of points) {
    const d = Math.abs(pt - time);
    if (d <= bestDist) {
      bestDist = d;
      best = pt;
    }
  }
  return best === undefined ? { time, snapped: false } : { time: best, snapped: true };
}

/** Times worth snapping to: project start, the playhead and every clip edge. */
export function collectSnapPoints(p: Project, opts: { excludeClipId?: string; playhead?: number } = {}): number[] {
  const pts = new Set<number>([0]);
  if (opts.playhead !== undefined) pts.add(round3(opts.playhead));
  for (const t of p.tracks) {
    for (const c of t.clips) {
      if (c.id === opts.excludeClipId) continue;
      pts.add(round3(c.start));
      pts.add(clipEnd(c));
    }
  }
  return [...pts].sort((a, b) => a - b);
}

/** Snap a moving clip by its start OR its end, whichever is closer to a point. */
export function snapMove(start: number, duration: number, points: number[], threshold: number): SnapResult {
  const a = snapTime(start, points, threshold);
  const b = snapTime(start + duration, points, threshold);
  if (!a.snapped && !b.snapped) return { time: start, snapped: false };
  const da = a.snapped ? Math.abs(a.time - start) : Infinity;
  const db = b.snapped ? Math.abs(b.time - (start + duration)) : Infinity;
  return da <= db ? { time: a.time, snapped: true } : { time: round3(b.time - duration), snapped: true };
}

/**
 * The clip that ends where `clip` begins on the same track (within a small
 * tolerance). Transitions blend from this clip's last frame.
 */
export function adjacentPrevious(track: Track, clip: Clip, tolerance = 0.05): Clip | undefined {
  let best: Clip | undefined;
  for (const c of track.clips) {
    if (c.id === clip.id) continue;
    const end = c.start + c.duration;
    if (Math.abs(end - clip.start) <= tolerance && (!best || end > best.start + best.duration)) best = c;
  }
  return best;
}

/* ------------------------------------------------------------ placement */

const overlaps =(a0: number, a1: number, b0: number, b1: number) => a0 < b1 - EPS && b0 < a1 - EPS;

export function isFree(track: Track, start: number, duration: number, excludeId?: string): boolean {
  const end = start + duration;
  return !track.clips.some((c) => c.id !== excludeId && overlaps(start, end, c.start, c.start + c.duration));
}

/** The closest non-overlapping start to `desired` on a track. */
export function nearestFreeStart(track: Track, desired: number, duration: number, excludeId?: string): number {
  const maxStart = Math.max(0, MAX_PROJECT_SECONDS - duration);
  const want = clamp(round3(desired), 0, maxStart);
  if (isFree(track, want, duration, excludeId)) return want;
  const others = track.clips.filter((c) => c.id !== excludeId);
  const candidates = new Set<number>([0]);
  for (const c of others) {
    candidates.add(round3(c.start + c.duration));
    candidates.add(round3(c.start - duration));
  }
  let best = Infinity;
  let bestDist = Infinity;
  for (const cand of candidates) {
    if (cand < 0 || cand > maxStart || !isFree(track, cand, duration, excludeId)) continue;
    const d = Math.abs(cand - want);
    if (d < bestDist - EPS || (Math.abs(d - bestDist) <= EPS && cand > best)) {
      best = cand;
      bestDist = d;
    }
  }
  return Number.isFinite(best) ? best : round3(others.reduce((m, c) => Math.max(m, c.start + c.duration), 0));
}

export function isContiguous(track: Track): boolean {
  const cs = sortedClips(track);
  for (let i = 1; i < cs.length; i++) {
    if (Math.abs(cs[i]!.start - (cs[i - 1]!.start + cs[i - 1]!.duration)) > 0.01) return false;
  }
  return true;
}

/**
 * The main video track looks after itself while it is gap-free: changing a clip's length, adding a
 * copy or deleting a clip moves the clips after it, so no black hole opens up in the middle of the
 * video. Layers, overlays, audio and a main track the person has already spaced out stay exactly
 * where they were placed.
 */
export function isMagneticTrack(p: Project, track: Track): boolean {
  return track.kind === 'video' && mainVideoTrack(p)?.id === track.id && isContiguous(track);
}

export function isMagnetic(p: Project, clipId: string): boolean {
  const loc = findClip(p, clipId);
  return !!loc && isMagneticTrack(p, loc.track);
}

/** How many seconds the end of a track can still grow before the project hits its length limit. */
function roomAtEnd(track: Track): number {
  const end = track.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  return Math.max(0, round3(MAX_PROJECT_SECONDS - end));
}

/** Swap `old` for `next` (same start, new length) and slide every clip that came after it by the change. */
function replaceAndRipple(p: Project, trackId: string, old: Clip, next: Clip): Project {
  const oldEnd = clipEnd(old);
  const delta = round3(next.duration - old.duration);
  return mapTrack(p, trackId, (t) =>
    withClips(
      t,
      t.clips.map((c) => {
        if (c.id === old.id) return next;
        return c.start >= oldEnd - EPS ? ({ ...c, start: round3(c.start + delta) } as Clip) : c;
      }),
    ),
  );
}

/* --------------------------------------------------------------- tracks */

/** Where a new track of `kind` should go: overlays on top, audio at the bottom. */
export function addTrack(p: Project, kind: TrackKind, name?: string): { project: Project; track: Track } {
  const count = p.tracks.filter((t) => t.kind === kind).length;
  const label = name ?? (count === 0 ? undefined : `${kind === 'video' ? 'Layer' : kind === 'overlay' ? 'Overlay' : 'Audio'} ${count + 1}`);
  const track = createTrack(kind, label);
  const tracks = [...p.tracks];
  if (kind === 'audio') tracks.push(track);
  else if (kind === 'overlay') tracks.unshift(track);
  else {
    const firstVideo = tracks.findIndex((t) => t.kind === 'video');
    tracks.splice(firstVideo < 0 ? tracks.length : firstVideo, 0, track);
  }
  return { project: { ...p, tracks }, track };
}

/** Returns the first track of `kind`, creating one if the project has none. */
export function ensureTrack(p: Project, kind: TrackKind): { project: Project; track: Track } {
  const existing = p.tracks.find((t) => t.kind === kind);
  if (existing) return { project: p, track: existing };
  return addTrack(p, kind);
}

/** The main video track = the LOWEST video track (drawn first, at the back). */
export function mainVideoTrack(p: Project): Track | undefined {
  const vids = p.tracks.filter((t) => t.kind === 'video');
  return vids[vids.length - 1];
}

export function canRemoveTrack(p: Project, trackId: string): boolean {
  const t = getTrack(p, trackId);
  if (!t) return false;
  return t.kind !== 'video' || p.tracks.filter((x) => x.kind === 'video').length > 1;
}

export function removeTrack(p: Project, trackId: string): Project {
  if (!canRemoveTrack(p, trackId)) return p;
  return { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) };
}

export function updateTrack(p: Project, trackId: string, patch: Partial<Pick<Track, 'name' | 'muted' | 'hidden'>>): Project {
  return mapTrack(p, trackId, (t) => ({ ...t, ...patch }));
}

/* ------------------------------------------------------------ add / move */

/**
 * Adds `clip` to a track, nudging it to the nearest free spot at or after its
 * requested start if that region is occupied. Returns the placed clip's id.
 */
export function addClip(p: Project, trackId: string, clip: Clip): { project: Project; clipId: string } {
  const track = getTrack(p, trackId);
  if (!track || !trackAccepts(track.kind, clip)) return { project: p, clipId: clip.id };
  const start = nearestFreeStart(track, clip.start, clip.duration);
  const placed = { ...clip, start } as Clip;
  return { project: mapTrack(p, trackId, (t) => withClips(t, [...t.clips, placed])), clipId: clip.id };
}

/** Adds a clip on the first suitable track (creating the track if needed). */
export function addClipAuto(p: Project, clip: Clip, preferTrackId?: string): { project: Project; clipId: string } {
  const preferred = preferTrackId ? getTrack(p, preferTrackId) : undefined;
  if (preferred && trackAccepts(preferred.kind, clip)) return addClip(p, preferred.id, clip);
  const kind = trackKindFor(clip);
  // Prefer the main (lowest) video track and the top overlay / first audio track.
  const candidates = p.tracks.filter((t) => t.kind === kind);
  const track = kind === 'video' ? candidates[candidates.length - 1] : candidates[0];
  if (track) return addClip(p, track.id, clip);
  const ensured = ensureTrack(p, kind);
  return addClip(ensured.project, ensured.track.id, clip);
}

/**
 * Adds a text or sticker clip exactly at its requested start. It goes on the
 * first overlay track that is free for that time span, and a new overlay track
 * is created when every existing one is busy (so it never slides away from the playhead).
 */
export function addOverlayClip(p: Project, clip: Clip): { project: Project; clipId: string } {
  const lanes = p.tracks.filter((t) => t.kind === 'overlay');
  const free = lanes.find((t) => isFree(t, clip.start, clip.duration));
  if (free) return addClip(p, free.id, clip);
  const created = addTrack(p, 'overlay');
  return addClip(created.project, created.track.id, clip);
}

export interface MoveOptions {
  /**
   * The project time under the pointer while dragging. On the gap-free main track the clip is slotted
   * in by where the pointer is (like a sortable list), so a long clip can still be dragged in front of
   * a short one. Without it the middle of the moved clip stands in for the pointer.
   */
  anchor?: number;
}

/**
 * Moves a clip in time and (optionally) to another compatible track.
 * On the gap-free main video track a move REORDERS the sequence and never leaves a gap;
 * everywhere else the clip lands on the nearest free spot (no overlaps).
 */
export function moveClip(p: Project, clipId: string, newStart: number, targetTrackId?: string, opts: MoveOptions = {}): Project {
  const loc = findClip(p, clipId);
  if (!loc) return p;
  const clip = loc.clip;
  let target = targetTrackId ? getTrack(p, targetTrackId) : loc.track;
  if (!target || !trackAccepts(target.kind, clip)) target = loc.track;
  const desired = Math.max(0, round3(newStart));

  if (target.id === loc.track.id && isMagneticTrack(p, target) && target.clips.length > 1) {
    const sorted = sortedClips(target);
    const others = sorted.filter((c) => c.id !== clipId);
    const point = opts.anchor ?? desired + clip.duration / 2;
    const k = others.filter((c) => c.start + c.duration / 2 < point).length;
    if (k === sorted.findIndex((c) => c.id === clipId)) return p; // still in the same slot
    return replaceTrackClips(p, target.id, repack([...others.slice(0, k), clip, ...others.slice(k)], sorted[0]!.start));
  }

  const start = nearestFreeStart(target, desired, clip.duration, clipId);
  if (target.id === loc.track.id) {
    if (Math.abs(start - clip.start) < EPS) return p;
    return replaceClip(p, { ...clip, start } as Clip);
  }
  const moved = { ...clip, start } as Clip;
  return {
    ...p,
    tracks: p.tracks.map((t) => {
      if (t.id === loc.track.id) return { ...t, clips: t.clips.filter((c) => c.id !== clipId) };
      if (t.id === target.id) return withClips(t, [...t.clips, moved]);
      return t;
    }),
  };
}

function repack(order: Clip[], firstStart: number): Clip[] {
  let cursor = firstStart;
  return order.map((c) => {
    const placed = { ...c, start: round3(cursor) } as Clip;
    cursor += c.duration;
    return placed;
  });
}

function replaceTrackClips(p: Project, trackId: string, clips: Clip[]): Project {
  return mapTrack(p, trackId, (t) => withClips(t, clips));
}

/** Swap a clip with its neighbour on the same track (keyboard-friendly reorder). */
export function nudgeClipOrder(p: Project, clipId: string, direction: -1 | 1): Project {
  const loc = findClip(p, clipId);
  if (!loc) return p;
  const cs = sortedClips(loc.track);
  const i = cs.findIndex((c) => c.id === clipId);
  const j = i + direction;
  if (j < 0 || j >= cs.length) return p;
  const left = direction === -1 ? cs[j]! : cs[i]!;
  const right = direction === -1 ? cs[i]! : cs[j]!;
  const gap = right.start - (left.start + left.duration);
  const newRight = { ...right, start: round3(left.start) } as Clip;
  const newLeft = { ...left, start: round3(left.start + right.duration + Math.max(0, gap)) } as Clip;
  return replaceTrackClips(p, loc.track.id, cs.map((c) => (c.id === left.id ? newLeft : c.id === right.id ? newRight : c)));
}

/* ----------------------------------------------------------------- trim */

function neighbours(track: Track, clip: Clip): { prevEnd: number; nextStart: number } {
  let prevEnd = 0;
  let nextStart = Infinity;
  for (const c of track.clips) {
    if (c.id === clip.id) continue;
    const e = c.start + c.duration;
    if (e <= clip.start + EPS) prevEnd = Math.max(prevEnd, e);
    if (c.start >= clip.start + clip.duration - EPS) nextStart = Math.min(nextStart, c.start);
  }
  return { prevEnd, nextStart };
}

export interface TrimOptions {
  /** Keep the track gap-free: the clips after this one follow the edge that moves. */
  ripple?: boolean;
  /** Start trims only: the clip as it was when a drag began, so repeating the call with a new pointer position never compounds. */
  origin?: Clip;
}

/**
 * Start trim on a gap-free track. The clip keeps its place; its first moments are cut away (or
 * given back) and every later clip follows. `edge` is the time the person is pointing at.
 */
function rippleTrimStart(p: Project, track: Track, clip: Clip, edge: number, origin?: Clip): Project {
  const base = origin && origin.id === clip.id && origin.type === clip.type ? origin : clip;
  const hasSource = isMediaClip(clip) && clip.type !== 'image';
  const srcIn0 = hasSource && isMediaClip(base) ? base.srcIn : 0;
  const cutMax = base.duration - MIN_CLIP;
  const cutMin = Math.max(hasSource ? -srcIn0 : -Infinity, base.duration - clip.duration - roomAtEnd(track));
  const cut = clamp(edge - base.start, Math.min(cutMin, cutMax), cutMax);
  const duration = round3(base.duration - cut);
  const next = { ...clip, duration } as Clip;
  let changed = Math.abs(duration - clip.duration) >= EPS;
  if (hasSource && isMediaClip(next)) {
    const srcIn = round3(srcIn0 + cut);
    if (Math.abs(srcIn - next.srcIn) >= EPS) changed = true;
    next.srcIn = srcIn;
  }
  return changed ? replaceAndRipple(p, track.id, clip, next) : p;
}

/** Move the START edge of a clip. Source-backed clips trim into their media. */
export function trimClipStart(p: Project, clipId: string, newStart: number, opts: TrimOptions = {}): Project {
  const loc = findClip(p, clipId);
  if (!loc) return p;
  const clip = loc.clip;
  if (opts.ripple) return rippleTrimStart(p, loc.track, clip, newStart, opts.origin);
  const asset = isMediaClip(clip) ? getAsset(p, clip.assetId) : undefined;
  const end = clip.start + clip.duration;
  const { prevEnd } = neighbours(loc.track, clip);
  let lo = prevEnd;
  if (isMediaClip(clip) && clip.type !== 'image' && isSourceLimited(clip, asset)) lo = Math.max(lo, clip.start - clip.srcIn);
  const hi = end - MIN_CLIP;
  const start = round3(clamp(newStart, Math.min(lo, hi), hi));
  const delta = start - clip.start;
  if (Math.abs(delta) < EPS) return p;
  const next = { ...clip, start, duration: round3(end - start) } as Clip;
  if (isMediaClip(clip) && clip.type !== 'image' && isMediaClip(next)) next.srcIn = round3(Math.max(0, clip.srcIn + delta));
  return replaceClip(p, next);
}

/** Move the END edge of a clip, clamped to its source length and its neighbour. */
export function trimClipEnd(p: Project, clipId: string, newEnd: number, opts: TrimOptions = {}): Project {
  const loc = findClip(p, clipId);
  if (!loc) return p;
  const clip = loc.clip;
  const asset = isMediaClip(clip) ? getAsset(p, clip.assetId) : undefined;
  const { nextStart } = neighbours(loc.track, clip);
  let hi = Math.min(opts.ripple ? Infinity : nextStart, clip.start + MAX_PROJECT_SECONDS);
  if (opts.ripple) hi = Math.min(hi, clipEnd(clip) + roomAtEnd(loc.track));
  if (isMediaClip(clip) && isSourceLimited(clip, asset)) hi = Math.min(hi, clip.start + (asset!.duration - clip.srcIn));
  const lo = clip.start + MIN_CLIP;
  const end = round3(clamp(newEnd, lo, Math.max(lo, hi)));
  const duration = round3(end - clip.start);
  if (Math.abs(duration - clip.duration) < EPS) return p;
  const next = { ...clip, duration } as Clip;
  return opts.ripple ? replaceAndRipple(p, loc.track.id, clip, next) : replaceClip(p, next);
}

/** Largest duration a clip could have right now (for numeric inputs). */
export function maxClipDuration(p: Project, clipId: string): number {
  const loc = findClip(p, clipId);
  if (!loc) return MIN_CLIP;
  const clip = loc.clip;
  const asset = isMediaClip(clip) ? getAsset(p, clip.assetId) : undefined;
  const magnetic = isMagneticTrack(p, loc.track);
  const { nextStart } = neighbours(loc.track, clip);
  let end = magnetic
    ? Math.min(clipEnd(clip) + roomAtEnd(loc.track), clip.start + MAX_PROJECT_SECONDS)
    : Math.min(nextStart, clip.start + MAX_PROJECT_SECONDS);
  if (isMediaClip(clip) && isSourceLimited(clip, asset)) end = Math.min(end, clip.start + (asset!.duration - clip.srcIn));
  return Math.max(MIN_CLIP, round3(end - clip.start));
}

/* ---------------------------------------------------------------- split */

export function canSplitAt(clip: Clip, time: number): boolean {
  return time > clip.start + MIN_CLIP - EPS && time < clip.start + clip.duration - MIN_CLIP + EPS;
}

/**
 * Splits a clip in two at project time `time`. The right half keeps playing
 * the same source from where the left half stopped. Per-clip fades and
 * transitions stay with the half they belong to.
 */
export function splitClip(p: Project, clipId: string, time: number): { project: Project; rightId?: string } {
  const loc = findClip(p, clipId);
  if (!loc || !canSplitAt(loc.clip, time)) return { project: p };
  const clip = loc.clip;
  const at = round3(time);
  const leftDur = round3(at - clip.start);
  const rightDur = round3(clip.start + clip.duration - at);
  const rightId = uid('clip');
  let left = { ...clip, duration: leftDur } as Clip;
  let right = { ...clip, id: rightId, start: at, duration: rightDur } as Clip;
  if (isMediaClip(clip) && clip.type !== 'image') (right as typeof clip).srcIn = round3(clip.srcIn + leftDur);
  if (isMediaClip(left) && isMediaClip(right)) {
    left = { ...left, fadeOut: 0 };
    right = { ...right, fadeIn: 0 };
  }
  if (isVisualClip(right)) right = { ...right, transitionIn: { ...right.transitionIn, type: 'cut' } };
  if (left.type === 'text' || left.type === 'sticker') {
    left = { ...left, animOut: { type: 'none', duration: left.animOut.duration } };
    right = { ...(right as typeof left), animIn: { type: 'none', duration: left.animIn.duration } };
  }
  const project = mapTrack(p, loc.track.id, (t) => withClips(t, [...t.clips.filter((c) => c.id !== clipId), left, right]));
  return { project, rightId };
}

/* ------------------------------------------------ duplicate / delete etc */

export function duplicateClip(p: Project, clipId: string): { project: Project; newId?: string } {
  const loc = findClip(p, clipId);
  if (!loc) return { project: p };
  const copy = structuredClone(loc.clip);
  copy.id = uid('clip');
  // On a gap-free main track the copy goes straight after the original and the rest move along.
  const ripple = isMagneticTrack(p, loc.track) && copy.duration <= roomAtEnd(loc.track) + EPS;
  const start = ripple ? clipEnd(loc.clip) : nearestFreeStart(loc.track, clipEnd(loc.clip), copy.duration);
  copy.start = start;
  if (isVisualClip(copy)) {
    copy.transitionIn = { ...copy.transitionIn, type: 'cut' };
    if (copy.slot) copy.slot = { ...copy.slot, id: uid('slot') };
  }
  if (ripple) {
    const after = clipEnd(loc.clip);
    return {
      project: mapTrack(p, loc.track.id, (t) =>
        withClips(t, [...t.clips.map((c) => (c.start >= after - EPS ? ({ ...c, start: round3(c.start + copy.duration) } as Clip) : c)), copy]),
      ),
      newId: copy.id,
    };
  }
  return { project: mapTrack(p, loc.track.id, (t) => withClips(t, [...t.clips, copy])), newId: copy.id };
}

export function deleteClip(p: Project, clipId: string, opts: { ripple?: boolean } = {}): Project {
  const loc = findClip(p, clipId);
  if (!loc) return p;
  const { clip, track } = loc;
  return mapTrack(p, track.id, (t) => {
    const rest = t.clips.filter((c) => c.id !== clipId);
    if (!opts.ripple) return { ...t, clips: rest };
    return { ...t, clips: rest.map((c) => (c.start >= clip.start + clip.duration - EPS ? ({ ...c, start: round3(c.start - clip.duration) } as Clip) : c)) };
  });
}

/** Remove every gap on a track so clips butt up against each other from 0. */
export function closeGaps(p: Project, trackId: string): Project {
  const track = getTrack(p, trackId);
  if (!track) return p;
  return replaceTrackClips(p, trackId, repack(sortedClips(track), 0));
}

/** Shallow patch for properties that do not affect timing. Timing goes through move/trim. */
export function patchClip(p: Project, clipId: string, patch: Partial<Clip>): Project {
  const loc = findClip(p, clipId);
  if (!loc) return p;
  const safe: Record<string, unknown> = { ...patch };
  for (const key of ['start', 'duration', 'id', 'type']) delete safe[key];
  return replaceClip(p, { ...loc.clip, ...safe } as Clip);
}

/** Apply `fn` to every visual clip (used by "apply filter to all"). */
export function mapVisualClips(p: Project, fn: (c: VisualClip) => Clip): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) => (t.kind === 'video' ? { ...t, clips: t.clips.map((c) => (isVisualClip(c) ? fn(c) : c)) } : t)),
  };
}

/* ---------------------------------------------------------- media swaps */

/** The most a clip can legitimately play from `asset`, given its srcIn. */
function playableFrom(asset: Asset): number {
  return asset.kind === 'image' || asset.duration <= 0 ? Infinity : asset.duration;
}

/**
 * Replace the media behind a visual clip (used for template slots and
 * "Replace media"). Source offset resets; a clip that is longer than the new
 * video is shortened, and a template slot ripples later clips left to close the gap.
 */
export function replaceClipAsset(p: Project, clipId: string, asset: Asset): Project {
  const loc = findClip(p, clipId);
  if (!loc || !isVisualClip(loc.clip) || (asset.kind !== 'image' && asset.kind !== 'video')) return p;
  const old = loc.clip;
  const maxDur = playableFrom(asset);
  const duration = round3(Math.min(old.duration, Math.max(MIN_CLIP, maxDur)));
  const removed = round3(old.duration - duration);
  const next = {
    ...old,
    type: asset.kind,
    assetId: asset.id,
    name: asset.name,
    srcIn: 0,
    duration,
    slot: old.slot ? { ...old.slot, filled: !asset.placeholder } : undefined,
  } as Clip;
  let out = replaceClip(p, next);
  if (removed > EPS && old.slot) {
    out = mapTrack(out, loc.track.id, (t) => ({
      ...t,
      clips: t.clips.map((c) => (c.id !== clipId && c.start >= old.start + old.duration - EPS ? ({ ...c, start: round3(c.start - removed) } as Clip) : c)),
    }));
  }
  return out;
}

/* ----------------------------------------------------------------- slots */

export interface SlotRef {
  clipId: string;
  trackId: string;
  index: number;
  label: string;
  accepts: 'image' | 'video' | 'any';
  filled: boolean;
  assetId: string;
  start: number;
  duration: number;
}

/** Template slots in play order (by start time, then track order). */
export function listSlots(p: Project): SlotRef[] {
  const out: Omit<SlotRef, 'index'>[] = [];
  for (const t of p.tracks) {
    for (const c of t.clips) {
      if (isVisualClip(c) && c.slot) {
        out.push({ clipId: c.id, trackId: t.id, label: c.slot.label, accepts: c.slot.accepts, filled: c.slot.filled, assetId: c.assetId, start: c.start, duration: c.duration });
      }
    }
  }
  out.sort((a, b) => a.start - b.start || p.tracks.findIndex((t) => t.id === a.trackId) - p.tracks.findIndex((t) => t.id === b.trackId));
  return out.map((s, index) => ({ ...s, index }));
}

export function slotAccepts(accepts: SlotRef['accepts'], asset: Asset): boolean {
  if (asset.kind === 'audio') return false;
  return accepts === 'any' || accepts === asset.kind;
}

/**
 * Fill template slots from a list of assets, in order. By default only slots
 * that are still empty are used; with `onlyEmpty: false` filling starts at slot 1.
 */
export function fillSlots(p: Project, assets: Asset[], opts: { onlyEmpty?: boolean } = {}): { project: Project; filled: number; unused: number } {
  const onlyEmpty = opts.onlyEmpty ?? true;
  const queue = assets.filter((a) => a.kind !== 'audio');
  let project = p;
  let filled = 0;
  for (const slot of listSlots(p).filter((s) => !onlyEmpty || !s.filled)) {
    // The first queued asset this slot can take (slots that accept only
    // photos skip over videos and leave them for later slots).
    const idx = queue.findIndex((a) => slotAccepts(slot.accepts, a));
    if (idx < 0) continue;
    const [asset] = queue.splice(idx, 1);
    project = replaceClipAsset(project, slot.clipId, asset!);
    filled++;
  }
  return { project, filled, unused: queue.length };
}
