import type { CSSProperties } from 'react';
import { LuType } from 'react-icons/lu';
import { defaultTextStyle, FONTS, TEXT_PRESETS, type TextPreset } from '../../core/presets.ts';
import { effectiveWeight } from '../../engine/fonts.ts';
import { addText } from '../../state/actions.ts';
import { useSession } from '../../state/hooks.ts';
import { Panel } from './Panel.tsx';

function rgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** The preset drawn with CSS at the size it will look on a 1080 px frame, scaled down to fit a tile. */
function previewStyle(preset: TextPreset): CSSProperties {
  const st = { ...defaultTextStyle(), ...preset.style };
  const k = 0.17;
  return {
    fontFamily: FONTS[st.font].stack,
    fontWeight: effectiveWeight(st.font, st.weight),
    fontStyle: st.italic ? 'italic' : 'normal',
    fontSize: Math.max(12, st.size * k),
    color: st.color,
    textTransform: st.uppercase ? 'uppercase' : 'none',
    letterSpacing: st.letterSpacing * k,
    textAlign: st.align,
    lineHeight: 1.1,
    textShadow: st.shadowBlur ? `0 0 ${Math.max(2, st.shadowBlur * k)}px ${st.shadowColor}` : undefined,
    WebkitTextStroke: st.strokeWidth ? `${Math.max(1, st.strokeWidth * k * 0.6)}px ${st.strokeColor}` : undefined,
    paintOrder: 'stroke fill',
    background: st.boxOpacity > 0 ? rgba(st.boxColor, st.boxOpacity) : undefined,
    padding: st.boxOpacity > 0 ? st.boxPadding * k : 0,
    borderRadius: st.boxRadius * k,
    maxWidth: '100%',
  };
}

export function TextPanel() {
  const session = useSession();
  return (
    <Panel title="Text" lead="Pick a style to add a title or caption at the playhead. Edit the words and look in the panel on the right.">
      <ul className="presets">
        {TEXT_PRESETS.map((preset) => (
          <li key={preset.id}>
            <button type="button" className="preset" onClick={() => addText(session, preset.id)} aria-label={`Add ${preset.name} text`}>
              <span className="preset__stage">
                <span style={previewStyle(preset)}>{preset.sample}</span>
              </span>
              <span className="preset__name">{preset.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="psec__hint panel__foot">
        <LuType size={13} aria-hidden="true" /> Text and stickers sit on their own tracks above the video, so you can move them freely in time.
      </p>
    </Panel>
  );
}
