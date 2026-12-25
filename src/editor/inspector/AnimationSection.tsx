import { ANIMATIONS } from '../../core/presets.ts';
import type { AnimationType, StickerClip, TextClip } from '../../core/types.ts';
import { Slider } from '../../ui/controls.tsx';
import { Section, SelectField, useEdit } from './parts.tsx';

/** How a title or sticker arrives and leaves. */
export function AnimationSection({ clip }: { clip: TextClip | StickerClip }) {
  const { patch, drag } = useEdit();
  const options = ANIMATIONS.filter((a) => clip.type === 'text' || !a.textOnly).map((a) => ({ value: a.type, label: a.name }));
  const half = Math.max(0.1, Math.min(3, Math.round((clip.duration / 2) * 10) / 10));
  return (
    <Section title="Animation">
      <SelectField<AnimationType> label="Entrance" value={clip.animIn.type} options={options} onChange={(type) => patch(clip.id, { animIn: { ...clip.animIn, type } })} />
      <Slider label="Entrance length" value={Math.min(clip.animIn.duration, half)} min={0.1} max={half} step={0.1} disabled={clip.animIn.type === 'none'} format={(v) => `${v.toFixed(1)} s`} onChange={(v) => patch(clip.id, { animIn: { ...clip.animIn, duration: v } }, 'animIn')} {...drag} />
      <SelectField<AnimationType> label="Exit" value={clip.animOut.type} options={options} onChange={(type) => patch(clip.id, { animOut: { ...clip.animOut, type } })} />
      <Slider label="Exit length" value={Math.min(clip.animOut.duration, half)} min={0.1} max={half} step={0.1} disabled={clip.animOut.type === 'none'} format={(v) => `${v.toFixed(1)} s`} onChange={(v) => patch(clip.id, { animOut: { ...clip.animOut, duration: v } }, 'animOut')} {...drag} />
    </Section>
  );
}
