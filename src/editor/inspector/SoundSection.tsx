import type { AudioClip, VisualClip } from '../../core/types.ts';
import { Slider, Toggle } from '../../ui/controls.tsx';
import { Section, useEdit } from './parts.tsx';

const pct = (v: number) => `${Math.round(v)}%`;

/** Volume, mute and fades for an audio clip or the sound of a video clip. */
export function SoundSection({ clip, title = 'Sound' }: { clip: AudioClip | VisualClip; title?: string }) {
  const { patch, drag } = useEdit();
  const fadeMax = Math.max(0.1, Math.min(10, Math.round((clip.duration / 2) * 10) / 10));
  return (
    <Section title={title}>
      <Toggle label="Mute this clip" checked={clip.muted} onChange={(muted) => patch(clip.id, { muted })} />
      <Slider label="Volume" value={Math.round(clip.volume * 100)} min={0} max={200} step={1} defaultValue={100} disabled={clip.muted} format={pct} onChange={(v) => patch(clip.id, { volume: v / 100 }, 'volume')} {...drag} />
      <Slider label="Fade in" value={Math.min(clip.fadeIn, fadeMax)} min={0} max={fadeMax} step={0.1} defaultValue={0} disabled={clip.muted} format={(v) => `${v.toFixed(1)} s`} onChange={(v) => patch(clip.id, { fadeIn: v }, 'fadeIn')} {...drag} />
      <Slider label="Fade out" value={Math.min(clip.fadeOut, fadeMax)} min={0} max={fadeMax} step={0.1} defaultValue={0} disabled={clip.muted} format={(v) => `${v.toFixed(1)} s`} onChange={(v) => patch(clip.id, { fadeOut: v }, 'fadeOut')} {...drag} />
    </Section>
  );
}
