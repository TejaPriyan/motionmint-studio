/**
 * Locally generated placeholder visuals. Nothing is downloaded: every image is
 * painted with canvas gradients and shapes from a palette + seed, so templates
 * and the sample library work offline and never depend on copyrighted artwork.
 */
import type { Asset, PlaceholderSpec, PlaceholderStyle } from '../core/types.ts';
import { clamp, seededRandom, uid } from '../core/util.ts';

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}
const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;

/** amount -1..1 : negative darkens towards black, positive lightens towards white. */
function shade(hex: string, amount: number): string {
  const rgb = hexToRgb(hex);
  const target = amount < 0 ? 0 : 255;
  const t = Math.abs(amount);
  return toHex(rgb.map((v) => v + (target - v) * t) as Rgb);
}
function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export const PLACEHOLDER_STYLES: PlaceholderStyle[] = ['aurora', 'dunes', 'sunset', 'grid', 'rings', 'stripes'];

export function drawPlaceholder(ctx: CanvasRenderingContext2D, w: number, h: number, spec: PlaceholderSpec): void {
  const rnd = seededRandom(spec.seed);
  const [c0, c1, c2] = spec.colors;
  const m = Math.min(w, h);
  ctx.save();
  switch (spec.style) {
    case 'aurora': {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, shade(c0, -0.45));
      g.addColorStop(0.55, shade(c1, -0.25));
      g.addColorStop(1, shade(c2, -0.5));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 6; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        const r = (0.3 + rnd() * 0.4) * Math.max(w, h) * 0.6;
        const col = [c0, c1, c2][i % 3]!;
        const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, rgba(col, 0.6));
        rg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }
    case 'dunes': {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, shade(c0, 0.1));
      sky.addColorStop(0.7, c1);
      sky.addColorStop(1, shade(c1, -0.2));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      const sx = w * (0.3 + rnd() * 0.4);
      const sy = h * 0.34;
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, m * 0.45);
      glow.addColorStop(0, rgba(shade(c2, 0.5), 0.55));
      glow.addColorStop(1, rgba(c2, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = shade(c2, 0.35);
      ctx.beginPath();
      ctx.arc(sx, sy, m * 0.11, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 4; i++) {
        const base = h * (0.52 + i * 0.12);
        const amp = h * (0.05 + rnd() * 0.04);
        const freq = (1.2 + rnd() * 1.4) * ((Math.PI * 2) / w);
        const phase = rnd() * Math.PI * 2;
        ctx.fillStyle = shade(c0, -0.15 - i * 0.17);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += Math.max(2, w / 160)) ctx.lineTo(x, base + Math.sin(x * freq + phase) * amp);
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'sunset': {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, shade(c2, -0.3));
      g.addColorStop(0.5, c1);
      g.addColorStop(0.78, c0);
      g.addColorStop(1, shade(c2, -0.55));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5;
      const cy = h * 0.58;
      ctx.fillStyle = rgba(shade(c0, 0.6), 0.92);
      ctx.beginPath();
      ctx.arc(cx, cy, m * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(c2, -0.55);
      ctx.fillRect(0, h * 0.68, w, h * 0.32);
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = rgba(shade(c0, 0.5), 0.35 - i * 0.04);
        const bw = m * (0.34 - i * 0.035);
        ctx.fillRect(cx - bw / 2, h * 0.7 + i * h * 0.03, bw, Math.max(2, h * 0.01));
      }
      break;
    }
    case 'grid': {
      ctx.fillStyle = shade(c0, -0.55);
      ctx.fillRect(0, 0, w, h);
      const glow = ctx.createRadialGradient(w * 0.5, h * 0.3, 0, w * 0.5, h * 0.3, Math.max(w, h) * 0.7);
      glow.addColorStop(0, rgba(c1, 0.55));
      glow.addColorStop(1, rgba(c1, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = rgba(c2, 0.28);
      ctx.lineWidth = Math.max(1, m / 380);
      const step = m / 9;
      for (let x = (w % step) / 2; x <= w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = (h % step) / 2; y <= h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = rgba(c1, 0.55);
        ctx.lineWidth = Math.max(2, m / 150);
        ctx.beginPath();
        ctx.arc(w * (0.2 + rnd() * 0.6), h * (0.2 + rnd() * 0.6), m * (0.06 + rnd() * 0.12), 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'rings': {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, c0);
      g.addColorStop(1, shade(c0, -0.5));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const cx = w * (0.55 + rnd() * 0.25);
      const cy = h * (0.3 + rnd() * 0.2);
      for (let i = 10; i >= 1; i--) {
        ctx.strokeStyle = rgba(i % 2 ? c1 : c2, 0.55);
        ctx.lineWidth = m * 0.012 + i * 0.6;
        ctx.beginPath();
        ctx.arc(cx, cy, i * m * 0.095, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = shade(c2, 0.2);
      ctx.beginPath();
      ctx.arc(cx, cy, m * 0.07, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'stripes': {
      ctx.fillStyle = c0;
      ctx.fillRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-0.38);
      const sw = m * 0.2;
      const span = Math.hypot(w, h);
      for (let i = -Math.ceil(span / sw); i <= Math.ceil(span / sw); i++) {
        ctx.fillStyle = i % 2 === 0 ? rgba(c1, 0.85) : rgba(c2, 0.7);
        ctx.fillRect(i * sw, -span, sw * 0.86, span * 2);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const shadeG = ctx.createLinearGradient(0, 0, 0, h);
      shadeG.addColorStop(0, 'rgba(0,0,0,0)');
      shadeG.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = shadeG;
      ctx.fillRect(0, 0, w, h);
      break;
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const vg = ctx.createRadialGradient(w / 2, h / 2, m * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

const cache = new Map<string, HTMLCanvasElement>();
const MAX_CACHE = 48;

/** A cached canvas holding the placeholder at the requested size (long side capped at 1280). */
export function getPlaceholderCanvas(spec: PlaceholderSpec, width: number, height: number): HTMLCanvasElement {
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const w = Math.max(16, Math.round(width * scale));
  const h = Math.max(16, Math.round(height * scale));
  const key = `${spec.style}|${spec.colors.join(',')}|${spec.seed}|${w}x${h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) drawPlaceholder(ctx, w, h, spec);
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(key, canvas);
  return canvas;
}

/** Small JPEG data URL for a placeholder asset (media panel / timeline). */
export function placeholderThumbnail(spec: PlaceholderSpec, width: number, height: number, maxSide = 240): string {
  const scale = maxSide / Math.max(width, height);
  const c = getPlaceholderCanvas(spec, Math.round(width * scale), Math.round(height * scale));
  return c.toDataURL('image/jpeg', 0.8);
}

/** The built-in "sample visuals" shown in the media panel so a new user can start without uploads. */
export const SAMPLE_VISUALS: { name: string; spec: PlaceholderSpec }[] = [
  { name: 'Aurora', spec: { style: 'aurora', colors: ['#7f7fd5', '#4de3c1', '#1d2b64'], seed: 11 } },
  { name: 'Dunes', spec: { style: 'dunes', colors: ['#f6b26b', '#e06666', '#ffe599'], seed: 23 } },
  { name: 'Sunset', spec: { style: 'sunset', colors: ['#ff9966', '#ff5e62', '#2b5876'], seed: 5 } },
  { name: 'Night grid', spec: { style: 'grid', colors: ['#141e30', '#4de3c1', '#6a85b6'], seed: 31 } },
  { name: 'Rings', spec: { style: 'rings', colors: ['#2c3e50', '#f2994a', '#56ccf2'], seed: 47 } },
  { name: 'Stripes', spec: { style: 'stripes', colors: ['#1f1c2c', '#ff6b8b', '#ffd84d'], seed: 3 } },
];

export function createSampleAsset(sample: { name: string; spec: PlaceholderSpec }, portrait: boolean): Asset {
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  return {
    id: uid('ast'),
    kind: 'image',
    name: `${sample.name} (generated)`,
    mime: 'image/x-generated',
    size: 0,
    duration: 0,
    width,
    height,
    hasAudio: false,
    thumbnail: placeholderThumbnail(sample.spec, width, height),
    placeholder: sample.spec,
  };
}
