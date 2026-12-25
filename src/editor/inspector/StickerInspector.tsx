import { getSticker, STICKERS } from '../../core/stickers.ts';
import type { StickerClip } from '../../core/types.ts';
import { ColorField } from '../../ui/controls.tsx';
import { StickerGlyph } from '../StickerGlyph.tsx';
import { AnimationSection } from './AnimationSection.tsx';
import { Section, SelectField, useEdit } from './parts.tsx';
import { TimingSection } from './TimingSection.tsx';
import { TransformSection } from './TransformSection.tsx';

export function StickerInspector({ clip }: { clip: StickerClip }) {
  const { patch } = useEdit();
  const def = getSticker(clip.stickerId);
  return (
    <>
      <Section title="Sticker">
        <div className="stickerpreview">
          <StickerGlyph def={def} color={clip.color} size={64} />
          <span>{def.name}</span>
        </div>
        <SelectField label="Shape" value={clip.stickerId} options={STICKERS.map((s) => ({ value: s.id, label: `${s.name} (${s.category})` }))} onChange={(stickerId) => patch(clip.id, { stickerId, name: getSticker(stickerId).name })} />
        <ColorField label="Color" value={clip.color} onChange={(color) => patch(clip.id, { color }, 'color')} />
      </Section>
      <TimingSection clip={clip} />
      <TransformSection clip={clip} />
      <AnimationSection clip={clip} />
    </>
  );
}
