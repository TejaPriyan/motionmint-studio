/**
 * Original vector stickers. Every sticker is authored on a 100x100 grid as SVG
 * path data, so the exact same geometry is used by the UI (inline <svg>) and by
 * the canvas compositor (Path2D) - what you see in the panel is what exports.
 */

export interface StickerLayer {
  d: string;
  mode: 'fill' | 'stroke';
  /** 'primary' uses the clip's colour; otherwise a fixed colour. */
  color?: string;
  width?: number;
  evenOdd?: boolean;
}

export interface StickerDef {
  id: string;
  name: string;
  category: 'Arrows' | 'Shapes' | 'Frames' | 'Badges' | 'Decor';
  defaultColor: string;
  layers: StickerLayer[];
}

const f = (n: number) => Math.round(n * 100) / 100;

function starPath(points: number, outer: number, inner: number, cx = 50, cy = 52, rotate = -Math.PI / 2): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const ang = rotate + (i * Math.PI) / points;
    pts.push(`${f(cx + r * Math.cos(ang))} ${f(cy + r * Math.sin(ang))}`);
  }
  return `M${pts.join('L')}Z`;
}

const circle = (cx: number, cy: number, r: number) =>
  `M${f(cx - r)} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

export const STICKERS: StickerDef[] = [
  { id: 'arrow', name: 'Arrow', category: 'Arrows', defaultColor: '#4de3c1', layers: [{ d: 'M8 38H56V20L94 50L56 80V62H8Z', mode: 'fill' }] },
  {
    id: 'arrow-curve', name: 'Curved arrow', category: 'Arrows', defaultColor: '#ffd84d',
    layers: [
      { d: 'M12 80C14 44 40 22 74 26', mode: 'stroke', width: 8 },
      { d: 'M64 8L92 28L62 46Z', mode: 'fill' },
    ],
  },
  { id: 'chevrons', name: 'Chevrons', category: 'Arrows', defaultColor: '#ffffff', layers: [{ d: 'M20 22L50 50L20 78M52 22L82 50L52 78', mode: 'stroke', width: 9 }] },
  { id: 'star', name: 'Star', category: 'Shapes', defaultColor: '#ffd84d', layers: [{ d: starPath(5, 46, 19), mode: 'fill' }] },
  { id: 'sparkle', name: 'Sparkle', category: 'Shapes', defaultColor: '#ffffff', layers: [{ d: 'M50 4C54 34 66 46 96 50C66 54 54 66 50 96C46 66 34 54 4 50C34 46 46 34 50 4Z', mode: 'fill' }] },
  { id: 'heart', name: 'Heart', category: 'Shapes', defaultColor: '#ff6b8b', layers: [{ d: 'M50 88C20 66 8 48 8 32C8 18 19 10 30 10C40 10 47 16 50 24C53 16 60 10 70 10C81 10 92 18 92 32C92 48 80 66 50 88Z', mode: 'fill' }] },
  { id: 'ring', name: 'Ring', category: 'Shapes', defaultColor: '#ffffff', layers: [{ d: circle(50, 50, 38), mode: 'stroke', width: 7 }] },
  { id: 'bolt', name: 'Bolt', category: 'Shapes', defaultColor: '#ffd84d', layers: [{ d: 'M58 4L20 56H44L36 96L80 38H55Z', mode: 'fill' }] },
  { id: 'frame', name: 'Round frame', category: 'Frames', defaultColor: '#ffffff', layers: [{ d: 'M24 10H76Q90 10 90 24V76Q90 90 76 90H24Q10 90 10 76V24Q10 10 24 10Z', mode: 'stroke', width: 5 }] },
  { id: 'brackets', name: 'Corners', category: 'Frames', defaultColor: '#ffffff', layers: [{ d: 'M10 32V10H32M68 10H90V32M90 68V90H68M32 90H10V68', mode: 'stroke', width: 6 }] },
  { id: 'polaroid', name: 'Polaroid', category: 'Frames', defaultColor: '#ffffff', layers: [{ d: 'M12 6H88V94H12ZM21 15H79V70H21Z', mode: 'fill', evenOdd: true }] },
  { id: 'bubble', name: 'Speech', category: 'Badges', defaultColor: '#ffffff', layers: [{ d: 'M20 14H80Q90 14 90 24V56Q90 66 80 66H46L28 86V66H20Q10 66 10 56V24Q10 14 20 14Z', mode: 'fill' }] },
  { id: 'burst', name: 'Burst', category: 'Badges', defaultColor: '#ff6b6b', layers: [{ d: starPath(16, 48, 39, 50, 50), mode: 'fill' }] },
  {
    id: 'check', name: 'Check badge', category: 'Badges', defaultColor: '#4de3c1',
    layers: [
      { d: circle(50, 50, 42), mode: 'fill' },
      { d: 'M30 51L44 65L71 36', mode: 'stroke', width: 9, color: '#0d1114' },
    ],
  },
  { id: 'pin', name: 'Location', category: 'Badges', defaultColor: '#ff6b6b', layers: [{ d: `M50 94C30 68 16 54 16 36C16 18 31 6 50 6C69 6 84 18 84 36C84 54 70 68 50 94Z${circle(50, 36, 11)}`, mode: 'fill', evenOdd: true }] },
  { id: 'banner', name: 'Banner', category: 'Badges', defaultColor: '#4de3c1', layers: [{ d: 'M4 26H96L83 50L96 74H4L17 50Z', mode: 'fill' }] },
  { id: 'squiggle', name: 'Squiggle', category: 'Decor', defaultColor: '#ffd84d', layers: [{ d: 'M6 56C16 38 26 74 38 56S60 38 70 56S88 72 94 54', mode: 'stroke', width: 7 }] },
  {
    id: 'confetti', name: 'Confetti', category: 'Decor', defaultColor: '#ff9ecb',
    layers: [
      { d: `${circle(24, 26, 7)}${circle(74, 18, 5)}${circle(80, 66, 8)}${circle(30, 78, 5)}`, mode: 'fill' },
      { d: 'M52 40L60 48L52 56L44 48ZM12 52L18 58L12 64L6 58Z', mode: 'fill', color: '#ffd84d' },
    ],
  },
  {
    id: 'sun', name: 'Sun', category: 'Decor', defaultColor: '#ffd84d',
    layers: [
      { d: circle(50, 50, 20), mode: 'fill' },
      { d: 'M50 8V20M50 80V92M8 50H20M80 50H92M20 20L28 28M72 72L80 80M80 20L72 28M28 72L20 80', mode: 'stroke', width: 7 },
    ],
  },
];

export const STICKER_CATEGORIES = ['Arrows', 'Shapes', 'Frames', 'Badges', 'Decor'] as const;

export function getSticker(id: string): StickerDef {
  return STICKERS.find((s) => s.id === id) ?? STICKERS[0]!;
}
