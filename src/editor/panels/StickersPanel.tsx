import { STICKER_CATEGORIES, STICKERS } from '../../core/stickers.ts';
import { addSticker } from '../../state/actions.ts';
import { useSession } from '../../state/hooks.ts';
import { StickerGlyph } from '../StickerGlyph.tsx';
import { Panel, PanelSection } from './Panel.tsx';

export function StickersPanel() {
  const session = useSession();
  return (
    <Panel title="Stickers" lead="Vector shapes drawn by MotionMint. They stay sharp at any size, and you can recolor them.">
      {STICKER_CATEGORIES.map((category) => {
        const items = STICKERS.filter((s) => s.category === category);
        if (!items.length) return null;
        return (
          <PanelSection key={category} title={category}>
            <ul className="stickers">
              {items.map((s) => (
                <li key={s.id}>
                  <button type="button" className="sticker" onClick={() => addSticker(session, s.id)} aria-label={`Add ${s.name} sticker`} data-tip={s.name}>
                    <StickerGlyph def={s} size={44} />
                  </button>
                </li>
              ))}
            </ul>
          </PanelSection>
        );
      })}
    </Panel>
  );
}
