import { useRef } from 'react';
import { LuRefreshCw, LuRotateCcw, LuUpload } from 'react-icons/lu';
import { MIN_CLIP } from '../../core/constants.ts';
import { defaultAdjust, getAsset } from '../../core/project.ts';
import { FILTERS, getTransition, MOTIONS, TRANSITIONS } from '../../core/presets.ts';
import { slotAccepts } from '../../core/timeline.ts';
import type { Asset, FitMode, MotionType, TransitionType, VisualClip } from '../../core/types.ts';
import { clamp } from '../../core/util.ts';
import { supportsCanvasFilter } from '../../engine/compositor.ts';
import { ACCEPT_VISUAL } from '../../media/fileTypes.ts';
import { replaceClipMedia } from '../../state/actions.ts';
import { useProject, useSession } from '../../state/hooks.ts';
import { Button, ColorField, Segmented, Slider } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { useImport } from '../useImport.ts';
import { Pair, Section, SelectField, useEdit } from './parts.tsx';
import { SoundSection } from './SoundSection.tsx';
import { TimingSection } from './TimingSection.tsx';
import { TransformSection } from './TransformSection.tsx';

const pct = (v: number) => `${Math.round(v)}`;

function ReplaceMedia({ clip }: { clip: VisualClip }) {
  const session = useSession();
  const project = useProject();
  const { toast } = useFeedback();
  const importer = useImport();
  const picker = useRef<HTMLInputElement>(null);
  const accepts = clip.slot?.accepts ?? 'any';
  const candidates = project.assets.filter((a) => a.id !== clip.assetId && a.kind !== 'audio' && slotAccepts(accepts, a) && !(a.placeholder && a.id.startsWith('ph_')));

  const apply = (asset: Asset) => {
    if (!slotAccepts(accepts, asset)) {
      toast(`This slot takes ${accepts === 'image' ? 'photos' : 'videos'} only.`, { kind: 'error' });
      return;
    }
    replaceClipMedia(session, clip.id, asset);
  };

  return (
    <Section title={clip.slot ? `Template slot: ${clip.slot.label}` : 'Replace media'}>
      {clip.slot && (
        <p className="field__hint">
          {clip.slot.filled ? 'This slot shows your media.' : 'This slot still shows a generated placeholder.'} Replacing it keeps the layout, effects and timing.
        </p>
      )}
      <Button small onClick={() => picker.current?.click()} disabled={importer.progress !== null}>
        <LuUpload size={14} aria-hidden="true" /> Choose a file
      </Button>
      <input
        ref={picker}
        type="file"
        hidden
        accept={accepts === 'image' ? 'image/*' : accepts === 'video' ? 'video/*' : ACCEPT_VISUAL}
        onChange={(e) => {
          const files = e.target.files;
          e.target.value = '';
          void importer.run(files, { allowed: accepts === 'any' ? ['image', 'video'] : [accepts], addToTimeline: false }).then((assets) => assets[0] && apply(assets[0]));
        }}
      />
      {candidates.length > 0 && (
        <label className="field">
          <span className="field__label">Or use media already in this project</span>
          <select
            className="select"
            value=""
            onChange={(e) => {
              const asset = getAsset(session.store.getProject(), e.target.value);
              if (asset) apply(asset);
            }}
          >
            <option value="">Choose…</option>
            {candidates.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {clip.type === 'video' && <p className="field__hint"><LuRefreshCw size={12} aria-hidden="true" /> A video that is shorter than this clip shortens the clip to match.</p>}
    </Section>
  );
}

export function VisualInspector({ clip }: { clip: VisualClip }) {
  const { patch, drag } = useEdit();
  const maxTrans = Math.max(MIN_CLIP, Math.min(2, Math.round(clip.duration * 10) / 10));
  const adj = clip.adjust;
  const setAdj = (change: Partial<typeof adj>, key: string) => patch(clip.id, { adjust: { ...adj, ...change } }, key);
  const lookModified = clip.filter !== 'none' || adj.brightness !== 0 || adj.contrast !== 0 || adj.saturation !== 0 || adj.blur !== 0;
  const isVideo = clip.type === 'video';

  return (
    <>
      <TimingSection clip={clip} />

      <Section title="Fit">
        <Segmented<FitMode>
          label="How the picture fills the frame"
          full
          value={clip.fit}
          onChange={(fit) => patch(clip.id, { fit })}
          options={[
            { value: 'fit', label: 'Fit', tip: 'Show the whole picture, with bars if the shapes differ' },
            { value: 'fill', label: 'Fill', tip: 'Cover the frame, cropping the edges' },
          ]}
        />
      </Section>

      <TransformSection clip={clip} />

      <Section title="Look">
        {!supportsCanvasFilter && <p className="field__hint">This browser cannot draw filters or color adjustments, so they will not show here or in the export.</p>}
        <SelectField label="Filter" value={clip.filter} options={FILTERS.map((f) => ({ value: f.id, label: f.name }))} onChange={(filter) => patch(clip.id, { filter })} />
        <Slider label="Brightness" value={adj.brightness} min={-100} max={100} defaultValue={0} format={pct} onChange={(v) => setAdj({ brightness: v }, 'brightness')} {...drag} />
        <Slider label="Contrast" value={adj.contrast} min={-100} max={100} defaultValue={0} format={pct} onChange={(v) => setAdj({ contrast: v }, 'contrast')} {...drag} />
        <Slider label="Saturation" value={adj.saturation} min={-100} max={100} defaultValue={0} format={pct} onChange={(v) => setAdj({ saturation: v }, 'saturation')} {...drag} />
        <Slider label="Blur" value={adj.blur} min={0} max={20} step={0.5} defaultValue={0} format={(v) => v.toFixed(1)} onChange={(v) => setAdj({ blur: v }, 'blur')} {...drag} />
        <Button small disabled={!lookModified} onClick={() => patch(clip.id, { filter: 'none', adjust: defaultAdjust() })}>
          <LuRotateCcw size={14} aria-hidden="true" /> Reset look
        </Button>
      </Section>

      <Section title="Shape and border" defaultOpen={false}>
        <Slider label="Rounded corners" value={clip.radius} min={0} max={50} defaultValue={0} format={(v) => `${Math.round(v)}%`} onChange={(v) => patch(clip.id, { radius: v }, 'radius')} {...drag} />
        <Pair>
          <Slider label="Border" value={clip.border.width} min={0} max={40} defaultValue={0} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch(clip.id, { border: { ...clip.border, width: v } }, 'bw')} {...drag} />
          <ColorField label="Border color" value={clip.border.color} onChange={(color) => patch(clip.id, { border: { ...clip.border, color } }, 'bc')} />
        </Pair>
      </Section>

      <Section title="Camera movement" defaultOpen={false}>
        <SelectField<MotionType> label="Movement" value={clip.motion} options={MOTIONS.map((m) => ({ value: m.type, label: m.name }))} onChange={(motion) => patch(clip.id, { motion })} />
      </Section>

      <Section title="Transition in">
        <SelectField<TransitionType>
          label="Style"
          value={clip.transitionIn.type}
          options={TRANSITIONS.map((t) => ({ value: t.type, label: t.name }))}
          onChange={(type) => {
            const info = getTransition(type);
            patch(clip.id, { transitionIn: { type, duration: type === 'cut' ? 0 : clamp(clip.transitionIn.duration > 0 ? clip.transitionIn.duration : info.defaultDuration, MIN_CLIP, maxTrans) } });
          }}
        />
        <Slider
          label="Length"
          value={clip.transitionIn.type === 'cut' ? 0 : Math.min(clip.transitionIn.duration, maxTrans)}
          min={0.1}
          max={maxTrans}
          step={0.1}
          disabled={clip.transitionIn.type === 'cut'}
          format={(v) => `${v.toFixed(1)} s`}
          onChange={(v) => patch(clip.id, { transitionIn: { ...clip.transitionIn, duration: v } }, 'trans')}
          {...drag}
        />
      </Section>

      {isVideo && <SoundSection clip={clip} title="Sound of this video" />}

      <ReplaceMedia clip={clip} />
    </>
  );
}
