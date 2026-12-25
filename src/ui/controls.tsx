import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { colorToHex } from '../core/util.ts';

/* ------------------------------------------------------------ buttons */

type Variant = 'default' | 'primary' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  small?: boolean;
  active?: boolean;
}

const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ');

export function Button({ variant = 'default', small, active, className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={cls('btn', variant !== 'default' && `btn--${variant}`, small && 'btn--sm', active && 'btn--active', className)} {...rest} />;
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Accessible name; also shown as the tooltip. */
  label: string;
  variant?: Variant;
  small?: boolean;
  active?: boolean;
  tipPos?: 'top' | 'bottom' | 'right';
  children: ReactNode;
}

export function IconButton({ label, variant = 'ghost', small, active, tipPos, className, children, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      className={cls('btn', 'btn--icon', variant !== 'default' && `btn--${variant}`, small && 'btn--sm', active && 'btn--active', className)}
      aria-label={label}
      data-tip={label}
      data-tip-pos={tipPos}
      aria-pressed={active === undefined ? undefined : active}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------- fields */

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {hint && <span style={{ color: 'var(--text-faint)', fontSize: 'var(--fs-xs)' }}>{hint}</span>}
    </label>
  );
}

export function FieldGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field__label" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** When set, a Reset link appears once the value differs from it. */
  defaultValue?: number;
  onChange: (value: number) => void;
  /** Pointer drag boundaries, so a whole drag can be one undo step. */
  onDragStart?: () => void;
  onDragEnd?: () => void;
  format?: (value: number) => string;
  disabled?: boolean;
}

export function Slider({ label, value, min, max, step = 1, defaultValue, onChange, onDragStart, onDragEnd, format, disabled }: SliderProps) {
  const id = useId();
  const dragging = useRef(false);
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;
  const span = max - min || 1;
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  const text = format ? format(value) : String(value);
  const endDrag = useCallback(() => {
    if (!dragging.current) return;
    dragging.current = false;
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    onDragEndRef.current?.();
  }, []);
  useEffect(() => () => endDrag(), [endDrag]);
  return (
    <div className="slider">
      <div className="slider__head">
        <label className="field__label" htmlFor={id}>
          {label}
        </label>
        <span className="row" style={{ gap: 8 }}>
          {defaultValue !== undefined && Math.abs(value - defaultValue) > 1e-9 && !disabled && (
            <button type="button" className="slider__reset" onClick={() => onChange(defaultValue)} aria-label={`Reset ${label}`}>
              Reset
            </button>
          )}
          <output className="slider__value" htmlFor={id}>
            {text}
          </output>
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={text}
        style={{ '--pct': `${pct}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={() => {
          if (dragging.current) return;
          dragging.current = true;
          onDragStart?.();
          window.addEventListener('pointerup', endDrag);
          window.addEventListener('pointercancel', endDrag);
        }}
      />
    </div>
  );
}

interface SegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; tip?: string }[];
  onChange: (value: T) => void;
  full?: boolean;
}

export function Segmented<T extends string | number>({ label, value, options, onChange, full }: SegmentedProps<T>) {
  return (
    <div className={cls('seg', full && 'seg--full')} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} data-tip={o.tip} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="row" style={{ gap: 8, cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 600, color: 'var(--text-dim)' }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Native colour picker plus a hex box that only commits valid values without losing focus. */
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const safe = colorToHex(value, '#ffffff');
  const [draft, setDraft] = useState(safe);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(safe);
  }, [safe]);
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field__label" aria-hidden="true">
        {label}
      </span>
      <div className="row">
        <input
          type="color"
          value={safe}
          aria-label={`${label} picker`}
          onChange={(e) => {
            setDraft(e.target.value);
            onChange(e.target.value);
          }}
        />
        <input
          className="input mono"
          value={draft}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label} hex value`}
          onFocus={() => {
            focused.current = true;
          }}
          onBlur={() => {
            focused.current = false;
            setDraft(safe);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            const v = raw.startsWith('#') ? raw : `#${raw}`;
            if (HEX.test(v)) onChange(v.toLowerCase());
          }}
        />
      </div>
    </div>
  );
}
