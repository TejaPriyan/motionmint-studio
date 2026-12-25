import { useEffect, useState } from 'react';
import { TEMPLATES, buildTemplateProject, type TemplateDef } from '../core/templates.ts';
import { renderProjectThumbnail } from '../engine/thumbnail.ts';

const cache = new Map<string, string>();
let running: Promise<void> | null = null;
const listeners = new Set<() => void>();

const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** Renders every template once, one at a time so the page stays responsive. Each thumbnail is a real frame of the template. */
function renderAll(): Promise<void> {
  if (!running) {
    running = (async () => {
      for (const def of TEMPLATES) {
        if (cache.has(def.id)) continue;
        try {
          cache.set(def.id, await renderProjectThumbnail(buildTemplateProject(def), { size: 360 }));
        } catch {
          cache.set(def.id, '');
        }
        for (const l of [...listeners]) l();
        await pause();
      }
    })();
  }
  return running;
}

/** Template id -> thumbnail data URL. Fills in as each one finishes rendering. */
export function useTemplateThumbs(): Record<string, string> {
  const [, bump] = useState(0);
  useEffect(() => {
    const on = () => bump((n) => n + 1);
    listeners.add(on);
    void renderAll();
    return () => {
      listeners.delete(on);
    };
  }, []);
  return Object.fromEntries(cache);
}

export async function templateThumbnail(def: TemplateDef): Promise<string> {
  const hit = cache.get(def.id);
  if (hit) return hit;
  const url = await renderProjectThumbnail(buildTemplateProject(def), { size: 360 });
  cache.set(def.id, url);
  return url;
}
