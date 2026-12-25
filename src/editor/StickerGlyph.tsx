import type { StickerDef } from '../core/stickers.ts';

/** A sticker drawn as inline SVG from the same path data the compositor draws with, so panel and export match. */
export function StickerGlyph({ def, color, size = 48 }: { def: StickerDef; color?: string; size?: number }) {
  const primary = color ?? def.defaultColor;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" focusable="false" strokeLinecap="round" strokeLinejoin="round">
      {def.layers.map((l, i) => {
        const c = !l.color || l.color === 'primary' ? primary : l.color;
        return l.mode === 'fill' ? (
          <path key={i} d={l.d} fill={c} fillRule={l.evenOdd ? 'evenodd' : 'nonzero'} />
        ) : (
          <path key={i} d={l.d} fill="none" stroke={c} strokeWidth={l.width ?? 6} />
        );
      })}
    </svg>
  );
}
