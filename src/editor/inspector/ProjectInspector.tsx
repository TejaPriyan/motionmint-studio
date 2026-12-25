import { useEffect, useState } from 'react';
import { LuArchive, LuMousePointerClick } from 'react-icons/lu';
import { ASPECTS, FRAME_RATES, outputSize, RESOLUTIONS, resolutionLabel } from '../../core/constants.ts';
import { getProjectDuration } from '../../core/project.ts';
import type { AspectId, FrameRate } from '../../core/types.ts';
import { formatDuration } from '../../core/util.ts';
import { downloadBlob } from '../../engine/export/index.ts';
import { renderProjectThumbnail } from '../../engine/thumbnail.ts';
import { renameProject, setSetting } from '../../state/actions.ts';
import { useProject, useSession } from '../../state/hooks.ts';
import { backupFileName, packProjectArchive } from '../../storage/archive.ts';
import { Button, ColorField, Segmented } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { Section, SelectField } from './parts.tsx';

/** Shown when no clip is selected: the shape, size and speed of the whole video. */
export function ProjectInspector() {
  const session = useSession();
  const project = useProject();
  const { toast } = useFeedback();
  const s = project.settings;
  const [name, setName] = useState(project.name);
  const [backingUp, setBackingUp] = useState(false);
  useEffect(() => setName(project.name), [project.name]);
  const size = outputSize(s.aspect, s.resolution);
  const clips = project.tracks.reduce((n, t) => n + t.clips.length, 0);
  const aspect = ASPECTS.find((a) => a.id === s.aspect);

  const downloadBackup = async () => {
    setBackingUp(true);
    try {
      const current = session.store.getProject();
      let thumbnail: string | undefined;
      try {
        thumbnail = (await renderProjectThumbnail(current, { size: 240 })) || undefined;
      } catch {
        thumbnail = undefined;
      }
      const blob = packProjectArchive(current, session.library, { thumbnail });
      downloadBlob(blob, backupFileName(current.name));
      toast('Project backup downloaded (.motionmint).', { kind: 'ok' });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create a project backup.', { kind: 'error' });
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <>
      <div className="notice" role="note">
        <LuMousePointerClick size={16} aria-hidden="true" />
        <span>Select a clip on the timeline or in the preview to edit it. These settings apply to the whole video.</span>
      </div>

      <Section title="Project">
        <label className="field">
          <span className="field__label">Name</span>
          <input
            className="input"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => renameProject(session, name)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        <p className="field__hint" style={{ margin: 0 }}>
          {formatDuration(getProjectDuration(project))} long · {clips} {clips === 1 ? 'clip' : 'clips'}
        </p>
      </Section>

      <Section title="Shape">
        <Segmented<AspectId> label="Aspect ratio" value={s.aspect} onChange={(a) => setSetting(session, 'aspect', a)} options={ASPECTS.map((a) => ({ value: a.id, label: a.label, tip: a.hint }))} full />
        {aspect && <p className="field__hint" style={{ margin: 0 }}>{aspect.hint}</p>}
        <ColorField label="Background" value={s.background} onChange={(hex) => setSetting(session, 'background', hex)} />
      </Section>

      <Section title="Quality">
        <SelectField<number>
          label="Resolution"
          value={s.resolution}
          options={RESOLUTIONS.map((r) => ({ value: r, label: `${resolutionLabel(r)} · ${outputSize(s.aspect, r).width}×${outputSize(s.aspect, r).height}` }))}
          onChange={(v) => setSetting(session, 'resolution', v)}
        />
        <SelectField<FrameRate> label="Frame rate" value={s.fps} options={FRAME_RATES.map((f) => ({ value: f, label: `${f} frames per second` }))} onChange={(v) => setSetting(session, 'fps', v)} />
        <p className="field__hint" style={{ margin: 0 }}>
          Exports at {size.width}×{size.height}. You can change this again in the export window.
        </p>
      </Section>

      <Section title="Backup" defaultOpen={false}>
        <Button small disabled={backingUp} onClick={() => void downloadBackup()}>
          <LuArchive size={14} aria-hidden="true" /> {backingUp ? 'Packing backup...' : 'Download project backup'}
        </Button>
        <p className="field__hint" style={{ margin: 0 }}>
          Saves the timeline and its media into one <span className="mono">.motionmint</span> file you can reopen on any device.
        </p>
      </Section>
    </>
  );
}
