import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { patchClip } from '../../core/timeline.ts';
import type { Clip } from '../../core/types.ts';
import { clamp, round3 } from '../../core/util.ts';
import { useSession } from '../../state/hooks.ts';

/** A collapsible group of related settings. Native <details>, keeping its own open state across re-renders. */
export function Section({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      className="isec"
      open={open}
      onToggle={(e) => {
        const next = e.currentTarget.open;
        if (next !== open) setOpen(next);
      }}
    >
      <summary className="isec__title">{title}</summary>
      <div className="isec__body">{children}</div>
    </details>
  );
}

/** Two controls side by side. */
export function Pair({ children }: { children: ReactNode }) {
  return <div className="pair">{children}</div>;
}

/**
 * Editing helpers for the selected clip. Slider drags become one undo step
 * (gestures); typing and keyboard nudges that share a key within a moment are
 * merged by the history.
 */
export function useEdit() {
  const { store } = useSession();
  const patch = useCallback(
    (id: string, change: Partial<Clip>, key?: string) => {
      store.commit((project) => patchClip(project, id, change), { key: key ? `${id}:${key}` : undefined });
    },
    [store],
  );
  const drag = useMemo(() => ({ onDragStart: () => store.beginGesture(), onDragEnd: () => store.endGesture() }), [store]);
  return { store, patch, drag };
}

const UNIT_WORDS: Record<string, string> = { s: 'seconds', '%': 'percent', '°': 'degrees', px: 'pixels' };

const fmt = (v: number, digits: number) => String(round3(Number(v.toFixed(digits))));

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  digits?: number;
  suffix?: string;
  disabled?: boolean;
  hint?: string;
  onCommit: (value: number) => void;
}

/** A number box that applies its value on Enter or when it loses focus, so half-typed numbers never reach the project. */
export function NumberField({ label, value, min, max, step = 0.1, digits = 2, suffix, disabled, hint, onCommit }: NumberFieldProps) {
  const [text, setText] = useState(fmt(value, digits));
  const [tick, setTick] = useState(0);
  const editing = useRef(false);
  const hintId = useId();
  useEffect(() => {
    if (!editing.current) setText(fmt(value, digits));
  }, [value, digits, tick]);

  const commit = () => {
    const parsed = parseFloat(text.replace(',', '.'));
    editing.current = false;
    if (Number.isFinite(parsed)) onCommit(clamp(parsed, min, max));
    setTick((t) => t + 1);
  };

  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <span className="numfield">
        <input
          className="input mono"
          inputMode="decimal"
          aria-label={suffix ? `${label} (${UNIT_WORDS[suffix] ?? suffix})` : label}
          aria-describedby={hint ? hintId : undefined}
          value={text}
          disabled={disabled}
          step={step}
          onFocus={(e) => {
            editing.current = true;
            e.currentTarget.select();
          }}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (editing.current) commit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              editing.current = false;
              setTick((t) => t + 1);
              e.stopPropagation();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const base = parseFloat(text.replace(',', '.'));
              const next = clamp((Number.isFinite(base) ? base : value) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1), min, max);
              editing.current = false;
              onCommit(next);
              setTick((t) => t + 1);
            }
          }}
        />
        {suffix && <span className="numfield__suffix" aria-hidden="true">{suffix}</span>}
      </span>
      {hint && <span className="field__hint" id={hintId}>{hint}</span>}
    </label>
  );
}

export function SelectField<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <select
        className="select"
        value={String(value)}
        disabled={disabled}
        onChange={(e) => {
          const picked = options.find((o) => String(o.value) === e.target.value);
          if (picked) onChange(picked.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
