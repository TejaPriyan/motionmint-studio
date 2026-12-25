/** Pure ruler maths for the timeline (no React, so it is unit tested directly). */

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];

/** Seconds between labelled ruler ticks: the smallest round step that leaves `minPx` between labels. */
export function rulerStep(pps: number, minPx = 84): number {
  return STEPS.find((s) => s * pps >= minPx) ?? STEPS[STEPS.length - 1]!;
}

export interface Tick {
  time: number;
  major: boolean;
  label?: string;
}

export function rulerLabel(time: number, step: number): string {
  const total = Math.round(time * 10) / 10;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return step >= 1 ? `${m}:${String(Math.round(s)).padStart(2, '0')}` : `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** Ticks for the visible time window only, so a long project never creates thousands of elements. */
export function rulerTicks(from: number, to: number, pps: number): Tick[] {
  const step = rulerStep(pps);
  const division = [10, 5, 4, 2, 1].find((d) => (step / d) * pps >= 10) ?? 1;
  const minor = step / division;
  const first = Math.max(0, Math.floor(from / minor));
  const last = Math.ceil(to / minor);
  const out: Tick[] = [];
  for (let i = first; i <= last; i++) {
    const time = Math.round(i * minor * 1e6) / 1e6;
    const major = i % division === 0;
    out.push({ time, major, label: major ? rulerLabel(time, step) : undefined });
  }
  return out;
}
