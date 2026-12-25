import { getAsset } from '../../core/project.ts';
import type { AudioClip } from '../../core/types.ts';
import { formatDuration } from '../../core/util.ts';
import { useProject, useSession } from '../../state/hooks.ts';
import { Section } from './parts.tsx';
import { SoundSection } from './SoundSection.tsx';
import { TimingSection } from './TimingSection.tsx';

export function AudioInspector({ clip }: { clip: AudioClip }) {
  const session = useSession();
  const project = useProject();
  const asset = getAsset(project, clip.assetId);
  const missing = session.library.isMissing(clip.assetId);
  return (
    <>
      <Section title="File">
        <p className="field__hint" style={{ margin: 0 }}>
          {asset ? `${asset.name} · ${formatDuration(asset.duration)}` : 'This audio is no longer in the project.'}
          {missing ? ' The file is missing: open the Audio panel to choose it again.' : ''}
        </p>
      </Section>
      <TimingSection clip={clip} />
      <SoundSection clip={clip} title="Volume and fades" />
    </>
  );
}
