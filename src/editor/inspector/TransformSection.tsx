import { LuCrosshair, LuRotateCcw } from 'react-icons/lu';
import { defaultTransform } from '../../core/project.ts';
import type { StickerClip, TextClip, VisualClip } from '../../core/types.ts';
import { Button, Slider } from '../../ui/controls.tsx';
import { Section, useEdit } from './parts.tsx';

const pct = (v: number) => `${Math.round(v)}%`;

/** Size, position, rotation and opacity: the same four controls for pictures, text and stickers. */
export function TransformSection({ clip, title = 'Position and size' }: { clip: VisualClip | TextClip | StickerClip; title?: string }) {
  const { patch, drag } = useEdit();
  const t = clip.transform;
  const set = (change: Partial<typeof t>, key: string) => patch(clip.id, { transform: { ...t, ...change } }, key);
  const centered = Math.abs(t.x) < 1e-6 && Math.abs(t.y) < 1e-6;
  const isDefault = centered && Math.abs(t.scale - 1) < 1e-6 && Math.abs(t.rotation) < 1e-6 && Math.abs(clip.opacity - 1) < 1e-6;

  return (
    <Section title={title}>
      <Slider label="Size" value={Math.round(t.scale * 100)} min={10} max={400} step={1} defaultValue={100} format={pct} onChange={(v) => set({ scale: v / 100 }, 'scale')} {...drag} />
      <Slider label="Left / right" value={Math.round(t.x * 100)} min={-100} max={100} step={1} defaultValue={0} format={pct} onChange={(v) => set({ x: v / 100 }, 'x')} {...drag} />
      <Slider label="Up / down" value={Math.round(t.y * 100)} min={-100} max={100} step={1} defaultValue={0} format={pct} onChange={(v) => set({ y: v / 100 }, 'y')} {...drag} />
      <Slider label="Rotate" value={Math.round(t.rotation)} min={-180} max={180} step={1} defaultValue={0} format={(v) => `${Math.round(v)}°`} onChange={(v) => set({ rotation: v }, 'rot')} {...drag} />
      <Slider label="Opacity" value={Math.round(clip.opacity * 100)} min={0} max={100} step={1} defaultValue={100} format={pct} onChange={(v) => patch(clip.id, { opacity: v / 100 }, 'opacity')} {...drag} />
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Button small disabled={centered} onClick={() => set({ x: 0, y: 0 }, 'center')}>
          <LuCrosshair size={14} aria-hidden="true" /> Center
        </Button>
        <Button small disabled={isDefault} onClick={() => patch(clip.id, { transform: defaultTransform(), opacity: 1 })}>
          <LuRotateCcw size={14} aria-hidden="true" /> Reset all
        </Button>
      </div>
    </Section>
  );
}
