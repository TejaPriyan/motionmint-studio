import { FONTS } from '../core/presets.ts';
import { effectiveWeight } from './fonts.ts';
import type { TextClip } from '../core/types.ts';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface TextLayout {
  lines: string[];
  font: string;
  fontPx: number;
  lineHeightPx: number;
  /** Size of the text block (without the background box padding). */
  blockW: number;
  blockH: number;
  pad: number;
  /** Size including the background box padding. */
  boxW: number;
  boxH: number;
  scale: number;
  letterSpacingPx: number;
}

function setLetterSpacing(ctx: Ctx2D, px: number) {
  const c = ctx as unknown as { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
}

/** Wrap + measure a text clip for a W x H canvas. Sizes scale with the short side (1080 = 1x). */
export function layoutText(ctx: Ctx2D, clip: TextClip, W: number, H: number): TextLayout {
  const s = clip.style;
  const scale = Math.min(W, H) / 1080;
  const fontPx = Math.max(4, s.size * scale);
  const font = `${s.italic ? 'italic ' : ''}${effectiveWeight(s.font, s.weight)} ${fontPx}px ${FONTS[s.font].stack}`;
  const letterSpacingPx = s.letterSpacing * scale;
  ctx.save();
  ctx.font = font;
  setLetterSpacing(ctx, letterSpacingPx);
  const pad = s.boxOpacity > 0 ? s.boxPadding * scale : 0;
  const maxW = Math.max(fontPx, s.maxWidth * W - pad * 2);
  const raw = s.uppercase ? clip.text.toUpperCase() : clip.text;
  const lines: string[] = [];
  for (const para of raw.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(test).width > maxW) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
      // If a single unbroken word still exceeds the wrap width, break it across lines cleanly.
      if (ctx.measureText(line).width > maxW) {
        const chars = Array.from(line);
        let chunk = '';
        for (const ch of chars) {
          const nextChunk = chunk + ch;
          if (chunk && ctx.measureText(nextChunk).width > maxW) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        line = chunk;
      }
    }
    lines.push(line);
  }
  if (!lines.length) lines.push('');
  const lineHeightPx = fontPx * s.lineHeight;
  const blockW = Math.max(fontPx * 0.5, ...lines.map((l) => ctx.measureText(l).width));
  const blockH = lineHeightPx * lines.length;
  ctx.restore();
  return { lines, font, fontPx, lineHeightPx, blockW, blockH, pad, boxW: blockW + pad * 2, boxH: blockH + pad * 2, scale, letterSpacingPx };
}

function roundedRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Draw the text block centred on the current origin. `reveal` (0..1) shows
 * only the first part of the text (typewriter); alignment is computed from the
 * FULL lines so the text does not jitter while it types.
 */
export function drawTextBlock(ctx: Ctx2D, clip: TextClip, layout: TextLayout, reveal = 1): void {
  const s = clip.style;
  const { lines, lineHeightPx, blockW, blockH, pad, scale } = layout;
  ctx.save();
  if (s.boxOpacity > 0) {
    ctx.save();
    ctx.globalAlpha *= s.boxOpacity;
    ctx.fillStyle = s.boxColor;
    roundedRect(ctx, -layout.boxW / 2, -layout.boxH / 2, layout.boxW, layout.boxH, s.boxRadius * scale);
    ctx.fill();
    ctx.restore();
  }
  ctx.font = layout.font;
  setLetterSpacing(ctx, layout.letterSpacingPx);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const charLines = lines.map((l) => Array.from(l));
  const total = charLines.reduce((n, l) => n + l.length, 0);
  let remaining = reveal >= 1 ? total : Math.floor(total * Math.max(0, reveal));
  for (let i = 0; i < lines.length; i++) {
    const full = lines[i]!;
    const chars = charLines[i]!;
    const count = Math.max(0, Math.min(chars.length, remaining));
    const shown = count === chars.length ? full : chars.slice(0, count).join('');
    remaining -= chars.length;
    if (!shown) {
      if (remaining <= 0) break;
      continue;
    }
    const w = ctx.measureText(full).width;
    const x = s.align === 'left' ? -blockW / 2 : s.align === 'right' ? blockW / 2 - w : -w / 2;
    const y = -blockH / 2 + lineHeightPx * (i + 0.5) + 0 * pad;
    if (s.strokeWidth > 0) {
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = s.strokeWidth * scale * 2;
      ctx.strokeStyle = s.strokeColor;
      ctx.strokeText(shown, x, y);
      ctx.restore();
    }
    if (s.shadowBlur > 0) {
      ctx.shadowColor = s.shadowColor;
      ctx.shadowBlur = s.shadowBlur * scale;
      ctx.shadowOffsetY = s.shadowBlur * scale * 0.15;
    }
    ctx.fillStyle = s.color;
    ctx.fillText(shown, x, y);
  }
  ctx.restore();
}
