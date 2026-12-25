import type { CSSProperties } from 'react';
import { LuCircleAlert, LuMousePointerClick } from 'react-icons/lu';
import { buildFilter } from '../../core/effects.ts';
import { FILTERS, getFilter, MOTIONS } from '../../core/presets.ts';
import { mapVisualClips, patchClip } from '../../core/timeline.ts';
import { isVisualClip, type MotionType } from '../../core/types.ts';
import { supportsCanvasFilter } from '../../engine/compositor.ts';
import { assetThumb } from '../../media/thumbs.ts';
import { useProject, useSession } from '../../state/hooks.ts';
import { Button } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { Panel, PanelSection } from './Panel.tsx';
import { useVisualTarget } from './useVisualTarget.ts';

const NEUTRAL = { brightness: 0, contrast: 0, saturation: 0, blur: 0 };
const FALLBACK_BG = 'linear-gradient(135deg, #f6b26b 0%, #e06666 38%, #7f7fd5 70%, #1d2b64 100%)';

export function EffectsPanel() {
  const session = useSession();
  const project = useProject();
  const { toast } = useFeedback();
  const { clip, pickAtPlayhead } = useVisualTarget();
  const asset = clip ? project.assets.find((a) => a.id === clip.assetId) : undefined;
  const thumb = assetThumb(asset);
  const stage: CSSProperties = thumb ? { backgroundImage: `url("${thumb}")` } : { backgroundImage: FALLBACK_BG };
  const visuals = project.tracks.flatMap((t) => (t.kind === 'video' ? t.clips.filter(isVisualClip) : []));
  const canApplyFilterAll = !!clip && visuals.some((c) => c.filter !== clip.filter);
  const canApplyMotionAll = !!clip && visuals.some((c) => c.motion !== clip.motion);

  const setFilter = (id: string) => {
    if (clip) session.store.commit((p) => patchClip(p, clip.id, { filter: id }));
  };
  const setMotion = (motion: MotionType) => {
    if (clip) session.store.commit((p) => patchClip(p, clip.id, { motion }));
  };
  const applyAll = (what: 'filter' | 'motion') => {
    if (!clip) return;
    session.store.commit((p) => mapVisualClips(p, (c) => (what === 'filter' ? { ...c, filter: clip.filter } : { ...c, motion: clip.motion })));
    const count = visuals.length;
    if (what === 'filter') {
      toast(clip.filter === 'none' ? `Cleared filter on all ${count} clips.` : `Applied ${getFilter(clip.filter).name} filter to all ${count} clips.`, { kind: 'ok' });
    } else {
      const mName = MOTIONS.find((m) => m.type === clip.motion)?.name ?? clip.motion;
      toast(clip.motion === 'none' ? `Cleared camera movement on all ${count} clips.` : `Applied "${mName}" to all ${count} clips.`, { kind: 'ok' });
    }
  };

  return (
    <Panel title="Effects" lead="Change the look of a photo or video, and add slow camera movement.">
      {!supportsCanvasFilter && (
        <div className="notice notice--warn" role="note">
          <LuCircleAlert size={16} aria-hidden="true" />
          <span>This browser cannot draw filters, brightness, contrast, saturation or blur onto the video. They are saved, but only show in Chrome, Edge or Firefox.</span>
        </div>
      )}
      {!clip && (
        <div className="notice" role="note">
          <LuMousePointerClick size={16} aria-hidden="true" />
          <span>
            Select a photo or video on the timeline first.{' '}
            <button type="button" className="linkbtn" onClick={pickAtPlayhead}>
              Select the one at the playhead
            </button>
          </span>
        </div>
      )}

      <PanelSection title="Filters" hint={clip ? 'Previews use the selected clip.' : undefined}>
        <ul className="filters" aria-disabled={!clip}>
          {FILTERS.map((f) => {
            const on = clip?.filter === f.id;
            return (
              <li key={f.id}>
                <button type="button" className={`filter${on ? ' is-on' : ''}`} disabled={!clip} aria-pressed={on} onClick={() => setFilter(f.id)} aria-label={`${f.name} filter`}>
                  <span className="filter__img" style={{ ...stage, filter: buildFilter({ adjust: NEUTRAL, filter: f.id }, 1080) }} aria-hidden="true" />
                  <span className="filter__name">{f.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <Button small disabled={!canApplyFilterAll} onClick={() => applyAll('filter')}>
          {clip?.filter === 'none' ? 'Clear filter on every clip' : 'Use this filter on every clip'}
        </Button>
      </PanelSection>

      <PanelSection title="Camera movement" hint="A slow zoom or pan across the whole clip. Works best on photos.">
        <div className="chips" role="group" aria-label="Camera movement">
          {MOTIONS.map((m) => (
            <button key={m.type} type="button" className={`chip${clip?.motion === m.type ? ' is-on' : ''}`} disabled={!clip} aria-pressed={clip?.motion === m.type} onClick={() => setMotion(m.type)}>
              {m.name}
            </button>
          ))}
        </div>
        <Button small disabled={!canApplyMotionAll} onClick={() => applyAll('motion')}>
          {clip?.motion === 'none' ? 'Clear movement on every clip' : 'Use this movement on every clip'}
        </Button>
      </PanelSection>

      <p className="psec__hint panel__foot">Brightness, contrast, saturation, blur and opacity are in the settings panel on the right.</p>
    </Panel>
  );
}
