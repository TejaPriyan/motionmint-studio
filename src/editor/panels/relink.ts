import { MIN_CLIP } from '../../core/constants.ts';
import { isMediaClip, type Asset, type AssetKind, type Clip } from '../../core/types.ts';
import { round3 } from '../../core/util.ts';
import { validateFile } from '../../media/fileTypes.ts';
import { probeFile } from '../../media/probe.ts';
import type { EditorSession } from '../../state/session.ts';
import type { Feedback } from '../../ui/feedback.tsx';

/** `accept` value for the "choose the file again" picker of a missing asset. */
export function relinkAccept(asset: Asset): string {
  return asset.kind === 'audio' ? 'audio/*' : asset.kind === 'video' ? 'video/*' : 'image/*';
}

/**
 * Validates, probes and puts a re-chosen file back behind an asset whose original could
 * not be restored, refreshing its metadata and ensuring it is re-written to storage.
 */
export async function relinkAsset(session: EditorSession, asset: Asset, file: File | undefined, toast: Feedback['toast']): Promise<boolean> {
  if (!file) return false;
  const check = validateFile(file);
  if (!check.ok) {
    toast(check.message, { kind: 'error' });
    return false;
  }
  if (check.kind !== asset.kind) {
    const noun = (kind: AssetKind) => (kind === 'audio' ? 'an audio file' : kind === 'image' ? 'a photo' : 'a video');
    toast(`${asset.name} is ${noun(asset.kind)}, but ${file.name} is ${noun(check.kind)}. Choose ${noun(asset.kind)} to put it back.`, { kind: 'error' });
    return false;
  }
  let probed: Asset;
  try {
    probed = await probeFile(file, check.kind);
  } catch (err) {
    toast(err instanceof Error ? err.message : `${file.name} could not be decoded by this browser.`, { kind: 'error' });
    return false;
  }
  session.library.setBlob(asset.id, file);
  session.saver.unmarkStored(asset.id);
  session.store.commit((p) => ({
    ...p,
    assets: p.assets.map((a) =>
      a.id === asset.id
        ? {
            ...a,
            mime: probed.mime,
            size: probed.size,
            duration: probed.duration,
            width: probed.width,
            height: probed.height,
            hasAudio: probed.hasAudio,
            thumbnail: probed.thumbnail ?? a.thumbnail,
            peaks: probed.peaks ?? a.peaks,
          }
        : a,
    ),
    tracks: p.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => {
        if (!isMediaClip(c) || c.assetId !== asset.id || c.type === 'image' || probed.duration <= 0) return c;
        const srcIn = Math.min(c.srcIn, Math.max(0, round3(probed.duration - MIN_CLIP)));
        const maxDur = Math.max(MIN_CLIP, round3(probed.duration - srcIn));
        const duration = Math.min(c.duration, maxDur);
        if (srcIn === c.srcIn && duration === c.duration) return c;
        return { ...c, srcIn, duration } as Clip;
      }),
    })),
  }));
  session.saver.touch();
  toast(`${asset.name} is back. It will be saved with the project.`, { kind: 'ok' });
  return true;
}
