/**
 * Editing actions that need more than one step (import then place, split at the
 * playhead, delete with ripple...). Each one reads the session, commits a single
 * undoable change to the store, and returns what the UI should tell the person.
 * The pure operations they build on live in core/timeline.ts and are unit tested.
 */
import { clipEnd, clipsAt, createAudioClip, createStickerClip, createTextClip, createVisualClip, findClip, getAsset, getProjectDuration, trackAccepts } from '../core/project.ts';
import {
  addClip,
  addOverlayClip,
  canSplitAt,
  closeGaps,
  deleteClip,
  duplicateClip,
  ensureTrack,
  fillSlots,
  isMagneticTrack,
  mainVideoTrack,
  moveClip,
  nudgeClipOrder,
  replaceClipAsset,
  sortedClips,
  splitClip,
} from '../core/timeline.ts';
import type { Asset, AssetKind, AspectId, Clip, FrameRate, Project, ProjectSettings } from '../core/types.ts';
import { isMediaClip, isVisualClip } from '../core/types.ts';
import { round3 } from '../core/util.ts';
import { importFiles, type ImportResult } from '../media/library.ts';
import type { EditorSession } from './session.ts';

export interface ActionResult {
  ok: boolean;
  /** Plain-language note for a toast (always set when ok is false). */
  message?: string;
  /** Project time at which the clip that was just placed ends. */
  end?: number;
}

/* ------------------------------------------------------------- placement */

/** Where the next clip of the sequence should start: right after the last clip on the main video track. */
export function mainTrackEnd(p: Project): number {
  const track = mainVideoTrack(p);
  return track ? track.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0) : 0;
}

/** Pure: puts an asset on the timeline. Pictures and videos append to the main track, audio goes on the audio track. */
export function placeAsset(p: Project, asset: Asset, opts: { start?: number } = {}): { project: Project; clipId?: string } {
  if (asset.kind === 'audio') {
    const clip = createAudioClip(asset, opts.start ?? 0);
    const ensured = ensureTrack(p, 'audio');
    const res = addClip(ensured.project, ensured.track.id, clip);
    return { project: res.project, clipId: clip.id };
  }
  const clip = createVisualClip(asset, opts.start ?? mainTrackEnd(p));
  const ensured = ensureTrack(p, 'video');
  const main = mainVideoTrack(ensured.project) ?? ensured.track;
  const res = addClip(ensured.project, main.id, clip);
  return { project: res.project, clipId: clip.id };
}

/* ---------------------------------------------------------------- import */

/** Adds imported assets to the project (and optionally the timeline) as one undoable step. */
export function addAssets(session: EditorSession, assets: Asset[], opts: { addToTimeline?: boolean } = {}): string[] {
  if (!assets.length) return [];
  const placed: string[] = [];
  session.store.commit((p) => {
    let project: Project = { ...p, assets: [...p.assets, ...assets.filter((a) => !p.assets.some((x) => x.id === a.id))] };
    if (opts.addToTimeline) {
      for (const asset of assets) {
        const res = placeAsset(project, asset);
        project = res.project;
        if (res.clipId) placed.push(res.clipId);
      }
    }
    return project;
  });
  return placed;
}

export async function importMedia(
  session: EditorSession,
  files: File[],
  opts: { allowed?: AssetKind[]; addToTimeline?: boolean; onProgress?: (done: number, total: number, name: string) => void } = {},
): Promise<ImportResult> {
  const result = await importFiles(files, session.library, { allowed: opts.allowed, onProgress: opts.onProgress });
  addAssets(session, result.assets, { addToTimeline: opts.addToTimeline });
  return result;
}

/* ----------------------------------------------------- adding to timeline */

export function addAssetToTimeline(session: EditorSession, assetId: string, opts: { start?: number } = {}): ActionResult {
  const { store, player } = session;
  const asset = getAsset(store.getProject(), assetId);
  if (!asset) return { ok: false, message: 'That media is no longer in the project.' };
  if (session.library.isMissing(assetId)) return { ok: false, message: `${asset.name} is missing its file. Re-add it from the Media panel first.` };
  const start = opts.start ?? (asset.kind === 'audio' ? player.time : undefined);
  let clipId: string | undefined;
  store.commit(
    (p) => {
      const res = placeAsset(p, asset, { start });
      clipId = res.clipId;
      return res.project;
    },
  );
  if (!clipId) return { ok: false, message: 'There is no track that can hold this media.' };
  store.select(clipId);
  const placed = findClip(store.getProject(), clipId);
  if (placed && asset.kind !== 'audio') player.seek(placed.clip.start);
  return { ok: true };
}

/** Drops an asset onto a particular track at a particular time (dragging from the Media panel onto the timeline). */
export function addAssetAt(session: EditorSession, assetId: string, trackId: string, start: number): ActionResult {
  const { store, player } = session;
  const p = store.getProject();
  const asset = getAsset(p, assetId);
  if (!asset) return { ok: false, message: 'That media is no longer in the project.' };
  if (session.library.isMissing(assetId)) return { ok: false, message: `${asset.name} is missing its file. Re-add it from the Media panel first.` };
  const track = p.tracks.find((t) => t.id === trackId);
  if (!track) return { ok: false };
  const at = Math.max(0, round3(start));
  const clip = asset.kind === 'audio' ? createAudioClip(asset, at) : createVisualClip(asset, at);
  if (!trackAccepts(track.kind, clip)) {
    return { ok: false, message: asset.kind === 'audio' ? 'Audio goes on an audio track.' : 'Photos and videos go on a video track.' };
  }
  store.commit((cur) => addClip(cur, trackId, clip).project, { select: clip.id });
  const placed = findClip(store.getProject(), clip.id);
  if (placed) player.seek(placed.clip.start);
  return { ok: true, end: placed ? clipEnd(placed.clip) : undefined };
}

export function addText(session: EditorSession, presetId: string, text?: string): string | undefined {
  const { store, player } = session;
  const clip = createTextClip(player.time, { preset: presetId, text });
  let id: string | undefined;
  store.commit((p) => {
    const res = addOverlayClip(p, clip);
    id = res.clipId;
    return res.project;
  });
  if (id) store.select(id);
  return id;
}

export function addSticker(session: EditorSession, stickerId: string): string | undefined {
  const { store, player } = session;
  const clip = createStickerClip(stickerId, player.time);
  let id: string | undefined;
  store.commit((p) => {
    const res = addOverlayClip(p, clip);
    id = res.clipId;
    return res.project;
  });
  if (id) store.select(id);
  return id;
}

/* -------------------------------------------------------- selected clip */

export function splitSelected(session: EditorSession): ActionResult {
  const { store, player } = session;
  const p = store.getProject();
  const t = player.time;
  let id = store.getSelectedId();
  if (!id) {
    // Nothing selected: split whatever sits on the main track under the playhead.
    const main = mainVideoTrack(p);
    id = main?.clips.find((c) => t > c.start && t < clipEnd(c))?.id ?? null;
    if (!id) return { ok: false, message: 'Select a clip, then move the playhead over it and split.' };
  }
  const loc = findClip(p, id);
  if (!loc) return { ok: false, message: 'That clip no longer exists.' };
  if (!canSplitAt(loc.clip, t)) return { ok: false, message: 'Move the playhead inside the clip, at least 0.1 s from either end, to split it.' };
  const res = splitClip(p, id, t);
  store.commit(res.project, { select: res.rightId ?? id });
  return { ok: true };
}

/** Deletes the selected clip. On a gap-free video track the following clips close up. */
export function deleteSelected(session: EditorSession): ActionResult {
  const { store } = session;
  const id = store.getSelectedId();
  if (!id) return { ok: false, message: 'Select a clip first.' };
  const loc = findClip(store.getProject(), id);
  if (!loc) return { ok: false };
  const ripple = isMagneticTrack(store.getProject(), loc.track);
  store.commit((p) => deleteClip(p, id, { ripple }), { select: null });
  return { ok: true, message: 'Clip deleted. Press Ctrl/Cmd+Z to undo.' };
}

export function duplicateSelected(session: EditorSession): ActionResult {
  const { store } = session;
  const id = store.getSelectedId();
  if (!id) return { ok: false, message: 'Select a clip first.' };
  const res = duplicateClip(store.getProject(), id);
  if (!res.newId) return { ok: false };
  store.commit(res.project, { select: res.newId });
  return { ok: true };
}

/** Alt+arrow: reorder on a gap-free main track, otherwise slide by 0.1 s (or one frame with `fine`). */
export function nudgeSelected(session: EditorSession, direction: -1 | 1, fine: boolean): ActionResult {
  const { store } = session;
  const id = store.getSelectedId();
  if (!id) return { ok: false, message: 'Select a clip first.' };
  const p = store.getProject();
  const loc = findClip(p, id);
  if (!loc) return { ok: false };
  if (isMagneticTrack(p, loc.track) && loc.track.clips.length > 1 && !fine) {
    store.commit(nudgeClipOrder(p, id, direction));
    return { ok: true };
  }
  const step = fine ? 1 / p.settings.fps : 0.1;
  store.commit(moveClip(p, id, round3(loc.clip.start + direction * step)), { key: `nudge:${id}` });
  return { ok: true };
}

/** Selects the photo or video clip showing at the playhead (the top-most visible one), so effects have something to act on. */
export function selectVisualAtPlayhead(session: EditorSession): ActionResult {
  const { store, player } = session;
  const project = store.getProject();
  const dur = getProjectDuration(project);
  const t = Math.max(0, Math.min(player.time, Math.max(0, dur - 0.001)));
  const hit = clipsAt(project, t).find((x) => !x.track.hidden && isVisualClip(x.clip));
  if (!hit) return { ok: false, message: 'There is no photo or video at the playhead. Move the playhead over one, or click a clip.' };
  store.select(hit.clip.id);
  return { ok: true };
}

/** Number of clips that use an asset (to warn before removing media that is in use). */
export function assetUsage(p: Project, assetId: string): number {
  let n = 0;
  for (const t of p.tracks) for (const c of t.clips) if (isMediaClip(c) && c.assetId === assetId) n++;
  return n;
}

/** Removes an asset and every clip that uses it. The media file stays in memory so Undo can bring everything back. */
export function removeAsset(session: EditorSession, assetId: string): number {
  const used = assetUsage(session.store.getProject(), assetId);
  session.store.commit((p) => {
    const closed: string[] = [];
    let project: Project = {
      ...p,
      assets: p.assets.filter((a) => a.id !== assetId),
      tracks: p.tracks.map((t) => {
        const kept = t.clips.filter((c) => !(isMediaClip(c) && c.assetId === assetId));
        if (kept.length === t.clips.length) return t;
        if (isMagneticTrack(p, t) && sortedClips(t)[0]?.start === 0) closed.push(t.id);
        return { ...t, clips: kept };
      }),
    };
    for (const id of closed) project = closeGaps(project, id);
    return project;
  });
  return used;
}

/* ------------------------------------------------------ media and slots */

export function replaceClipMedia(session: EditorSession, clipId: string, asset: Asset) {
  session.store.commit((p) => replaceClipAsset(p, clipId, asset));
}

/** Pours a batch of photos / videos into template slots, in order, in one undoable step. */
export function fillTemplateSlots(session: EditorSession, assets: Asset[], onlyEmpty: boolean): { filled: number; unused: number } {
  let result = { filled: 0, unused: 0 };
  session.store.commit((p) => {
    const known = assets.filter((a) => !p.assets.some((x) => x.id === a.id));
    const withAssets: Project = known.length ? { ...p, assets: [...p.assets, ...known] } : p;
    const res = fillSlots(withAssets, assets, { onlyEmpty });
    result = { filled: res.filled, unused: res.unused };
    return res.project;
  });
  return result;
}

/* ------------------------------------------------------------- project */

export function renameProject(session: EditorSession, name: string) {
  const clean = name.trim() || 'Untitled project';
  session.store.commit((p) => (p.name === clean ? p : { ...p, name: clean }), { key: 'rename' });
}

export function setSetting<K extends keyof ProjectSettings>(session: EditorSession, key: K, value: ProjectSettings[K]) {
  session.store.commit((p) => (p.settings[key] === value ? p : { ...p, settings: { ...p.settings, [key]: value } }));
}

export const setAspect = (session: EditorSession, aspect: AspectId) => setSetting(session, 'aspect', aspect);
export const setFps = (session: EditorSession, fps: FrameRate) => setSetting(session, 'fps', fps);

/** Moves the playhead by `seconds`, snapped to whole frames and kept inside the project. */
export function stepPlayhead(session: EditorSession, seconds: number) {
  const { player, store } = session;
  const fps = store.getProject().settings.fps;
  const target = Math.round((player.time + seconds) * fps) / fps;
  player.pause();
  player.seek(Math.max(0, Math.min(target, getProjectDuration(store.getProject()))));
}

export type { Clip };
