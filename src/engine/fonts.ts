import type { FontKey } from '../core/types.ts';

/**
 * "Display" is meant to be a heavy, condensed face such as Impact. Those fonts have a single heavy
 * weight, so asking for weight 400 is right when one of them is installed. On a computer with none
 * of them the browser falls back to a plain sans-serif, which at weight 400 looks thin, so a bold
 * weight is requested instead. Everything that draws text goes through effectiveWeight().
 */
const HEAVY_FACES = ['Impact', 'Haettenschweiler', 'Arial Narrow Bold', 'Franklin Gothic Medium', 'Arial Black'];

type Probe = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function probeContext(): Probe | null {
  try {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(8, 8).getContext('2d');
    if (typeof document !== 'undefined') return document.createElement('canvas').getContext('2d');
  } catch {
    /* no canvas here (a test run, say) */
  }
  return null;
}

/** A face is installed when naming it changes how a test string measures, against two different fallbacks. */
function isInstalled(ctx: Probe, face: string): boolean {
  const sample = 'mmmmmmmmmmlli WwQq';
  const width = (stack: string) => {
    ctx.font = `64px ${stack}`;
    return ctx.measureText(sample).width;
  };
  return width(`"${face}", monospace`) !== width('monospace') || width(`"${face}", serif`) !== width('serif');
}

let heavy: boolean | undefined;

/** True when a real heavy display face is available (or when this environment cannot tell). */
export function hasHeavyDisplayFace(): boolean {
  if (heavy === undefined) {
    const ctx = probeContext();
    heavy = ctx ? HEAVY_FACES.some((f) => isInstalled(ctx, f)) : true;
  }
  return heavy;
}

export function effectiveWeight(font: FontKey, weight: number): number {
  return font === 'display' && weight < 700 && !hasHeavyDisplayFace() ? 800 : weight;
}
