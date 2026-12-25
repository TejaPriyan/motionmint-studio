import { FONT_KEYS, FONTS, getTextPreset, TEXT_PRESETS, defaultTextStyle } from '../../core/presets.ts';
import type { FontKey, TextAlign, TextClip } from '../../core/types.ts';
import { ColorField, Segmented, Slider, Toggle } from '../../ui/controls.tsx';
import { AnimationSection } from './AnimationSection.tsx';
import { Pair, Section, SelectField, useEdit } from './parts.tsx';
import { TimingSection } from './TimingSection.tsx';
import { TransformSection } from './TransformSection.tsx';

const pct = (v: number) => `${Math.round(v)}%`;
const px = (v: number) => `${Math.round(v)} px`;

export function TextInspector({ clip }: { clip: TextClip }) {
  const { patch, drag } = useEdit();
  const st = clip.style;
  const set = (change: Partial<typeof st>, key?: string) => patch(clip.id, { style: { ...st, ...change } }, key);

  return (
    <>
      <Section title="Words">
        <label className="field">
          <span className="field__label">Text</span>
          <textarea className="textarea" rows={3} maxLength={400} value={clip.text} onChange={(e) => patch(clip.id, { text: e.target.value }, 'text')} aria-label="Text shown on screen" />
        </label>
        <label className="field">
          <span className="field__label">Start from a style</span>
          <select
            className="select"
            value=""
            onChange={(e) => {
              if (!e.target.value) return;
              const preset = getTextPreset(e.target.value);
              patch(clip.id, { style: { ...defaultTextStyle(), ...preset.style }, animIn: { ...preset.animIn }, animOut: { ...preset.animOut } });
            }}
          >
            <option value="">Choose a style…</option>
            {TEXT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <TimingSection clip={clip} />

      <Section title="Type">
        <SelectField<FontKey> label="Font" value={st.font} options={FONT_KEYS.map((k) => ({ value: k, label: FONTS[k].label }))} onChange={(font) => set({ font })} />
        <Slider label="Size" value={Math.round(st.size)} min={20} max={300} defaultValue={96} format={px} onChange={(v) => set({ size: v }, 'size')} {...drag} />
        <div className="toggles">
          <Toggle label="Bold" checked={st.weight >= 700} onChange={(on) => set({ weight: on ? 800 : 400 })} />
          <Toggle label="Italic" checked={st.italic} onChange={(italic) => set({ italic })} />
          <Toggle label="Capitals" checked={st.uppercase} onChange={(uppercase) => set({ uppercase })} />
        </div>
        <ColorField label="Color" value={st.color} onChange={(color) => set({ color }, 'color')} />
        <Segmented<TextAlign>
          label="Alignment"
          full
          value={st.align}
          onChange={(align) => set({ align })}
          options={[
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Center' },
            { value: 'right', label: 'Right' },
          ]}
        />
        <Slider label="Letter spacing" value={st.letterSpacing} min={-5} max={30} step={0.5} defaultValue={0} format={(v) => v.toFixed(1)} onChange={(v) => set({ letterSpacing: v }, 'ls')} {...drag} />
        <Slider label="Line spacing" value={st.lineHeight} min={0.8} max={2} step={0.05} defaultValue={1.15} format={(v) => v.toFixed(2)} onChange={(v) => set({ lineHeight: v }, 'lh')} {...drag} />
        <Slider label="Wrap width" value={Math.round(st.maxWidth * 100)} min={20} max={100} defaultValue={84} format={pct} onChange={(v) => set({ maxWidth: v / 100 }, 'mw')} {...drag} />
      </Section>

      <Section title="Outline and shadow" defaultOpen={false}>
        <Pair>
          <Slider label="Outline" value={st.strokeWidth} min={0} max={30} defaultValue={0} format={px} onChange={(v) => set({ strokeWidth: v }, 'sw')} {...drag} />
          <ColorField label="Outline color" value={st.strokeColor} onChange={(strokeColor) => set({ strokeColor }, 'sc')} />
        </Pair>
        <Pair>
          <Slider label="Glow / shadow" value={st.shadowBlur} min={0} max={60} defaultValue={0} format={px} onChange={(v) => set({ shadowBlur: v }, 'sb')} {...drag} />
          <ColorField label="Shadow color" value={st.shadowColor} onChange={(shadowColor) => set({ shadowColor }, 'shc')} />
        </Pair>
      </Section>

      <Section title="Background box" defaultOpen={false}>
        <ColorField label="Box color" value={st.boxColor} onChange={(boxColor) => set({ boxColor }, 'bxc')} />
        <Slider label="Box opacity" value={Math.round(st.boxOpacity * 100)} min={0} max={100} defaultValue={0} format={pct} onChange={(v) => set({ boxOpacity: v / 100 }, 'bxo')} {...drag} />
        <Slider label="Padding" value={st.boxPadding} min={0} max={80} defaultValue={20} format={px} disabled={st.boxOpacity === 0} onChange={(v) => set({ boxPadding: v }, 'bxp')} {...drag} />
        <Slider label="Rounded corners" value={st.boxRadius} min={0} max={60} defaultValue={10} format={px} disabled={st.boxOpacity === 0} onChange={(v) => set({ boxRadius: v }, 'bxr')} {...drag} />
      </Section>

      <TransformSection clip={clip} />
      <AnimationSection clip={clip} />
    </>
  );
}
