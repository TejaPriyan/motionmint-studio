/** Small builders shared by the unit tests. Not used by the app. */
import { createAudioClip, createBlankProject, createVisualClip } from './project.ts';
import { addClip, mainVideoTrack } from './timeline.ts';
import type { Asset, Clip, Project } from './types.ts';

export function videoAsset(id = 'v1', duration = 10): Asset {
  return { id, kind: 'video', name: `${id}.mp4`, mime: 'video/mp4', size: 1000, duration, width: 1920, height: 1080, hasAudio: true };
}
export function imageAsset(id = 'i1'): Asset {
  return { id, kind: 'image', name: `${id}.jpg`, mime: 'image/jpeg', size: 1000, duration: 0, width: 1600, height: 1200, hasAudio: false };
}
export function audioAsset(id = 'a1', duration = 30): Asset {
  return { id, kind: 'audio', name: `${id}.mp3`, mime: 'audio/mpeg', size: 1000, duration, width: 0, height: 0, hasAudio: true };
}

export function projectWith(assets: Asset[]): Project {
  const p = createBlankProject({ name: 'Test' });
  return { ...p, assets };
}

/** Adds visual clips back-to-back on the main video track. Returns the clip ids. */
export function addSequence(p: Project, items: { asset: Asset; duration?: number }[]): { project: Project; ids: string[] } {
  let project = p;
  const ids: string[] = [];
  let cursor = 0;
  for (const it of items) {
    const clip = createVisualClip(it.asset, cursor, { duration: it.duration });
    const track = mainVideoTrack(project)!;
    const res = addClip(project, track.id, clip);
    project = res.project;
    ids.push(clip.id);
    cursor += clip.duration;
  }
  return { project, ids };
}

export function addAudio(p: Project, asset: Asset, start = 0): { project: Project; id: string } {
  const clip = createAudioClip(asset, start);
  const track = p.tracks.find((t) => t.kind === 'audio')!;
  return { project: addClip(p, track.id, clip).project, id: clip.id };
}

export function clipById(p: Project, id: string): Clip {
  for (const t of p.tracks) for (const c of t.clips) if (c.id === id) return c;
  throw new Error(`clip ${id} not found`);
}
