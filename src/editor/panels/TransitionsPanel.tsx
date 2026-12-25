import { LuCircleAlert, LuMousePointerClick } from 'react-icons/lu';
import { MIN_CLIP } from '../../core/constants.ts';
import { getTransition, TRANSITIONS } from '../../core/presets.ts';
import { mapVisualClips, patchClip } from '../../core/timeline.ts';
import { isVisualClip, type TransitionSpec, type TransitionType } from '../../core/types.ts';
import { clamp, round1 } from '../../core/util.ts';
import { useProject, useSession } from '../../state/hooks.ts';
import { Button, Slider } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { Panel, PanelSection } from './Panel.tsx';
import { useVisualTarget } from './useVisualTarget.ts';

/** A tiny diagram of what the transition does: the old clip (grey) and the new clip (mint). */
function Glyph({ type }: { type: TransitionType }) {
  const old = <rect x="2" y="2" width="52" height="32" rx="4" fill="#59656b" />;
  const fresh = (props: Record<string, unknown>) => <rect rx="4" fill="#6de8c2" {...props} />;
  return (
    <svg viewBox="0 0 56 36" width="56" height="36" aria-hidden="true" focusable="false">
      {old}
      {type === 'cut' && fresh({ x: 28, y: 2, width: 26, height: 32 })}
      {type === 'fade' && <rect x="2" y="2" width="52" height="32" rx="4" fill="#6de8c2" opacity="0.55" />}
      {type === 'dissolve' && (
        <>
          <rect x="2" y="2" width="52" height="32" rx="4" fill="#6de8c2" opacity="0.4" />
          <rect x="12" y="8" width="32" height="20" rx="3" fill="#6de8c2" opacity="0.4" />
        </>
      )}
      {type === 'slide-left' && fresh({ x: 24, y: 2, width: 30, height: 32 })}
      {type === 'slide-right' && fresh({ x: 2, y: 2, width: 30, height: 32 })}
      {type === 'slide-up' && fresh({ x: 2, y: 16, width: 52, height: 18 })}
      {type === 'wipe' && <path d="M2 2h30l-8 32H2Z" fill="#6de8c2" />}
      {type === 'zoom' && fresh({ x: 16, y: 8, width: 24, height: 20 })}
    </svg>
  );
}

export function TransitionsPanel() {
  const session = useSession();
  const project = useProject();
  const { toast } = useFeedback();
  const { clip, pickAtPlayhead } = useVisualTarget();
  const current = clip?.transitionIn ?? { type: 'cut' as TransitionType, duration: 0 };
  const maxDuration = clip ? round1(Math.max(MIN_CLIP, Math.min(2, clip.duration))) : 2;
  const visuals = project.tracks.flatMap((t) => (t.kind === 'video' ? t.clips.filter(isVisualClip) : []));
  const canApplyAll = !!clip && visuals.some((c) => c.transitionIn.type !== current.type || Math.abs(c.transitionIn.duration - current.duration) > 1e-4);

  const set = (spec: TransitionSpec) => {
    if (clip) session.store.commit((p) => patchClip(p, clip.id, { transitionIn: spec }), { key: `trans:${clip.id}` });
  };
  const choose = (type: TransitionType) => {
    const info = getTransition(type);
    // Switching style keeps a length the person already chose; leaving 'cut' starts from the style's own default.
    const keep = current.type !== 'cut' && current.duration > 0;
    set({ type, duration: type === 'cut' ? 0 : clamp(keep ? current.duration : info.defaultDuration, MIN_CLIP, maxDuration) });
  };
  const applyAll = () => {
    if (!clip) return;
    session.store.commit((p) => mapVisualClips(p, (c) => ({ ...c, transitionIn: { type: clip.transitionIn.type, duration: clamp(clip.transitionIn.duration, 0, Math.max(MIN_CLIP, c.duration)) } })));
    toast(
      clip.transitionIn.type === 'cut'
        ? `Removed transitions from all ${visuals.length} clips.`
        : `Applied ${getTransition(clip.transitionIn.type).name} transition to all ${visuals.length} clips.`,
      { kind: 'ok' },
    );
  };

  return (
    <Panel title="Transitions" lead="How one clip blends into the next. A transition plays at the start of the selected clip.">
      {!clip && (
        <div className="notice" role="note">
          <LuMousePointerClick size={16} aria-hidden="true" />
          <span>
            Select a clip on the video track first.{' '}
            <button type="button" className="linkbtn" onClick={pickAtPlayhead}>
              Select the one at the playhead
            </button>
          </span>
        </div>
      )}
      <PanelSection title="Style">
        <ul className="transitions">
          {TRANSITIONS.map((t) => {
            const on = clip ? current.type === t.type : false;
            return (
              <li key={t.type}>
                <button type="button" className={`trans${on ? ' is-on' : ''}`} disabled={!clip} aria-pressed={on} onClick={() => choose(t.type)} data-tip={t.description}>
                  <Glyph type={t.type} />
                  <span className="trans__name">{t.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </PanelSection>
      <PanelSection title="Length">
        <Slider
          label="Duration"
          value={current.type === 'cut' ? 0 : Math.min(current.duration, maxDuration)}
          min={0.1}
          max={maxDuration}
          step={0.1}
          disabled={!clip || current.type === 'cut'}
          onChange={(v) => set({ type: current.type, duration: v })}
          onDragStart={() => session.store.beginGesture()}
          onDragEnd={() => session.store.endGesture()}
          format={(v) => `${v.toFixed(1)} s`}
        />
        {clip && current.type !== 'cut' && clip.duration < 1 && (
          <p className="psec__hint">
            <LuCircleAlert size={13} aria-hidden="true" /> This clip is short, so the transition can only be {maxDuration.toFixed(1)} s long.
          </p>
        )}
        <Button small disabled={!canApplyAll} onClick={applyAll}>
          {current.type === 'cut' ? 'Remove transitions from every clip' : 'Use this transition on every clip'}
        </Button>
      </PanelSection>
    </Panel>
  );
}
