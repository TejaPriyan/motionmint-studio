import { MAX_PROJECT_SECONDS, MIN_CLIP } from '../../core/constants.ts';
import { clipEnd, getAsset, isSourceLimited } from '../../core/project.ts';
import { isMagnetic, maxClipDuration, moveClip, trimClipEnd } from '../../core/timeline.ts';
import type { Clip } from '../../core/types.ts';
import { isMediaClip } from '../../core/types.ts';
import { formatDuration, formatTime } from '../../core/util.ts';
import { useProject } from '../../state/hooks.ts';
import { NumberField, Pair, Section, useEdit } from './parts.tsx';

/** When the clip starts and how long it lasts. Typing a value is the precise alternative to dragging on the timeline. */
export function TimingSection({ clip }: { clip: Clip }) {
  const { store } = useEdit();
  const project = useProject();
  const asset = isMediaClip(clip) ? getAsset(project, clip.assetId) : undefined;
  const limited = isSourceLimited(clip, asset);
  const magnetic = isMagnetic(project, clip.id);
  const available = limited && asset && isMediaClip(clip) && clip.type !== 'image' ? Math.max(MIN_CLIP, asset.duration - clip.srcIn) : null;
  const maxDur = maxClipDuration(project, clip.id);
  const sourceNoun = asset?.kind === 'audio' ? 'audio file' : 'video';

  return (
    <Section title="Timing">
      <Pair>
        <NumberField label="Starts at" suffix="s" value={clip.start} min={0} max={MAX_PROJECT_SECONDS} onCommit={(v) => store.commit((p) => moveClip(p, clip.id, v))} />
        <NumberField
          label="Lasts"
          suffix="s"
          value={clip.duration}
          min={MIN_CLIP}
          max={maxDur}
          onCommit={(v) => store.commit((p) => trimClipEnd(p, clip.id, clip.start + v, { ripple: isMagnetic(p, clip.id) }))}
        />
      </Pair>
      <p className="field__hint">
        Ends at {formatTime(clipEnd(clip))}
        {available !== null && asset ? `. The source ${sourceNoun} is ${formatDuration(asset.duration)} long, so this clip can last up to ${formatDuration(available)}.` : '.'}
        {magnetic ? ' Clips after it move along when its length changes.' : ''}
      </p>
    </Section>
  );
}
