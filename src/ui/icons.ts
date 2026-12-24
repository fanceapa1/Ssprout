/**
 * Ink icons (no icon fonts, no emoji): slightly uneven sumi strokes in a 24×24 box, round caps,
 * one colour (`currentColor`), sometimes a pale wash under the line. Kept as data so the same
 * glyph is inline SVG in the page (`ICONS`) and a Path2D drawing in the studio (`drawIcon`).
 * Redrawn for the app shell (ADR 0135): bolder lines and clearer metaphors for the garden tools.
 */
export interface IconStroke {
  d: string;
  /** opacity of this stroke (default 1) */
  o?: number;
  /** stroke width in the 24 box (default STROKE) */
  w?: number;
  /** a wash fill under the line, as an opacity (default none) */
  fill?: number;
}

export const STROKE = 1.65;

const SPEAKER = 'M3.8 9.4c1.5-.1 2.9-.1 4.1-.3l4.6-3.9c.4 4.4.4 9.2.1 13.6l-4.7-3.6c-1.3-.2-2.7-.2-4.1-.3-.3-1.8-.3-3.7 0-5.5z';

export const ICON_STROKES = {
  mix: [
    { d: 'M4.1 6.4c5.1-.2 10.7-.2 15.8 0M4 12.2c5.2-.2 10.7-.2 16 .1M4.1 18c5.1-.2 10.6-.2 15.8 0', o: 0.65 },
    { d: 'M8 4.1c-.2 1.5-.2 3.1 0 4.6M16.2 9.8c-.1 1.6-.1 3.2 0 4.7M10.7 15.6c-.2 1.6-.2 3.2 0 4.7', w: 2.7 },
  ],
  waves: [{ d: 'M3.1 8.6c2.8-4.3 5.5 4.1 8.6 0s6 4.2 9.2-.2M3 14.2c3-4.2 5.6 4.1 8.7 0s6 4 9.1 0M4 19.1c2.7-3.2 5.1 3 8 0s5.5 3.2 8.1-.1' }],
  wind: [{ d: 'M3.1 8.7c4-.8 8.2.6 12-.2 4.9-1 4.1-6.3.8-4.6M3.2 13.1c5.3-.7 10.5.8 15.2-.2 4.1-1 3.7-4.9 1.2-4.4M3.3 17.4c3.4-.7 6.7.5 10-.1 4-.7 4.3 4 .9 3.2' }],
  bird: [{ d: 'M3.1 12.1c3.1-3.3 6.7-3 9 1 2.4-4.2 6.1-4.5 9-1.3M12 13.3l.2 3.2', w: 1.7 }],
  cricket: [{ d: 'M7.1 15c2.4-4.3 5.6-6.8 8.1-4.6 3 2.8-1 6-5.2 6.1M8.2 15.6l-4.7 4.1M12 15.6l3.6 4.5M13.9 10l-3.7-5.6M15.2 10.4l3.3-5.8M6.8 14.5L3 11.8M15.5 14l5.3.8' }],
  fire: [{ d: 'M12.2 3.2c2.3 4.6-.8 5.8.6 8.5 1.3-1.1 2.2-2.6 2.5-4.2 4.4 4.9 5.2 10.6 1 12.8-3.5 1.8-8.7.9-10.2-2.1-1.6-3.3.7-6.5 3.1-9.1-.2 2 .3 3.1 1 3.8 1.2-2.5-.4-5.8 2-9.7z', fill: 0.1 }],
  coffee: [{ d: 'M5.1 10.3c3.8-.2 7.2-.2 11 0 .1 3.3-.5 6.2-2.7 7.1-1.7.7-4.3.7-6-.2-1.9-1.1-2.3-3.6-2.3-6.9zM16.4 10.6c5.8-1 5.5 5.8-.8 4.5M3.5 20.1c5.5.5 11.2.5 17-.1M8.2 7.1c-2-1.9 1.9-2.2.1-4M13.3 7.1c-1.8-1.8 2.1-2.2.2-4', fill: 0.06 }],
  music: [{ d: 'M9.2 16.8c-.1-4.1 0-7.8.2-11.2 3.4-.4 6.6-1 9.8-1.6l-.1 10.6M9.3 8.7l9.7-1.6M9.1 16.4c-1.8-1.1-5.2.3-5 2.5.3 2.5 5.1 1.9 5-2.5zM19 14.2c-1.9-1.2-5.3.2-5.1 2.4.3 2.5 5.1 1.9 5.1-2.4z', fill: 0.12 }],
  noise: [{ d: 'M3.3 12.2l2.4-3.7 2.3 7.9 2.5-11.2 2.4 14 2.3-11.1 2.6 7.7 2.5-3.5', o: 0.85 }],
  soundOn: [
    { d: SPEAKER, fill: 0.14 },
    { d: 'M15.4 9.1c1 .9 1.5 1.9 1.5 3 0 1.1-.5 2.1-1.4 2.9' },
    { d: 'M17.9 6.6c1.7 1.5 2.6 3.4 2.6 5.5 0 2.1-.9 4-2.5 5.4', o: 0.8 },
  ],
  soundOff: [
    { d: SPEAKER, fill: 0.08 },
    { d: 'M15.6 9.6c1.4 1.3 2.7 2.8 3.9 4.6', o: 0.85 },
    { d: 'M19.6 9.4c-1.4 1.4-2.7 3-3.8 4.8', o: 0.85 },
  ],
  floating: [
    { d: 'M2.9 5.6c5.9-.3 12-.3 18.2.1.3 4.2.3 8.5 0 12.7-6.1.3-12.1.3-18.1 0-.4-4.3-.4-8.6-.1-12.8z', o: 0.6 },
    { d: 'M11.6 11.2c2.6-.1 5.2-.1 7.4.1.2 1.9.2 3.8 0 5.6-2.5.1-5 .1-7.4 0-.2-1.9-.2-3.8 0-5.7z', fill: 0.22 },
    { d: 'M15.3 12.6v1.7l1.2.8', w: 1.4 },
  ],
  book: [
    { d: 'M12 6.6c-2.6-1.6-5.5-2-8.8-1.6.2 4.4.2 8.8 0 13.2 3.3-.3 6.2.1 8.8 1.6 2.6-1.5 5.5-1.9 8.8-1.6-.2-4.4-.2-8.8 0-13.2-3.3-.4-6.2 0-8.8 1.6z' },
    { d: 'M12 6.8c.1 4.1.1 8.2 0 12.3', o: 0.55 },
    { d: 'M5.7 9.4c1.5-.1 2.8.1 4.1.6', o: 0.4, w: 1.2 },
    { d: 'M5.7 12.2c1.5-.1 2.8.1 4.1.6', o: 0.4, w: 1.2 },
    { d: 'M16.6 16.6c-.2-1.7-.1-3.2.4-4.6', w: 1.3 },
    { d: 'M16.9 12.1c-1-.3-1.6-1-1.6-1.9.9-.1 1.5.5 1.8 1.2', fill: 0.3, w: 1.3 },
    { d: 'M17.1 12c.2-1 .8-1.7 1.7-1.8.2.9-.3 1.6-1.3 2', fill: 0.3, w: 1.3 },
    { d: 'M16.9 11.6c-.4-.9-.2-1.9.4-2.5.6.6.6 1.6-.2 2.4', fill: 0.3, w: 1.3 },
    { d: 'M16.8 14.8c.7-.6 1.5-.8 2.3-.6-.4.7-1.2 1-2.1.8', fill: 0.3, w: 1.2 },
  ],
  data: [
    { d: 'M4.2 14.9c.1 1.6.1 3.1.1 4.6 5.2.2 10.4.2 15.5 0 .1-1.6.1-3 0-4.6' },
    { d: 'M12 3.9c.1 3.6.1 7.1 0 10.6' },
    { d: 'M8.4 11.1c1.3 1.2 2.5 2.4 3.6 3.6 1.1-1.2 2.3-2.4 3.6-3.6' },
  ],
  info: [
    { d: 'M12 3.4c4.9-.1 8.7 3.7 8.7 8.6 0 4.9-3.8 8.7-8.7 8.7-4.8 0-8.6-3.8-8.7-8.5-.1-4.6 3.5-8.6 8-8.8', fill: 0.08 },
    { d: 'M12.1 10.6c.1 2 .1 3.9 0 5.8', w: 1.9 },
    { d: 'M12 7.4h.1', w: 2.6 },
  ],
  close: [{ d: 'M6.6 6.7c3.6 3.4 7.2 7 10.7 10.6' }, { d: 'M17.3 6.6c-3.7 3.4-7.2 7-10.6 10.7' }],
  back: [{ d: 'M14.8 6.2c-2.1 1.9-4.1 3.8-5.9 5.8 1.9 2 3.9 3.9 5.9 5.8' }],
  swap: [
    { d: 'M6.3 9.4c1.3-2.6 3.9-4 6.6-3.7 2 .2 3.7 1.3 4.6 3' },
    { d: 'M17.8 5.9c0 1.1-.1 2.3-.3 3.3-1.1 0-2.1-.1-3.2-.3' },
    { d: 'M17.7 14.6c-1.3 2.6-3.9 4-6.6 3.7-2-.2-3.7-1.3-4.6-3' },
    { d: 'M6.2 18.1c0-1.1.1-2.3.3-3.3 1.1 0 2.1.1 3.2.3' },
  ],
  sprout: [
    { d: 'M12 20.2c-.1-3.1.1-6 .7-8.6' },
    { d: 'M12.6 12.4c1.5-2.6 3.9-3.6 6.2-3.3-.8 2.6-3.2 4-6.2 3.3z', fill: 0.18 },
    { d: 'M12.3 14.3c-1.4-1.9-3.4-2.6-5.4-2.2.8 2 2.9 3 5.4 2.2z', o: 0.85, fill: 0.14 },
    { d: 'M8.3 20.3c2.4-.4 5-.4 7.6 0', o: 0.6 },
  ],
  drops: [
    { d: 'M8.4 6.2c1.3 1.9 2.2 3.2 2.2 4.4 0 1.3-1 2.2-2.2 2.2-1.2 0-2.2-.9-2.2-2.2 0-1.2.9-2.5 2.2-4.4z' },
    { d: 'M15.6 10.2c1.3 1.9 2.2 3.2 2.2 4.4 0 1.3-1 2.2-2.2 2.2s-2.2-.9-2.2-2.2c0-1.2.9-2.5 2.2-4.4z', o: 0.75 },
  ],
  tick: [{ d: 'M5.8 12.6c1.3 1.1 2.5 2.4 3.6 3.8 2.6-3.6 5.4-6.8 8.8-9.6' }],
  pause: [
    { d: 'M9.3 6.6c.2 3.6.2 7.2 0 10.8', w: 2.3 },
    { d: 'M14.8 6.5c.2 3.7.1 7.3-.1 10.9', w: 2.3 },
  ],
  play: [{ d: 'M8.6 6.3c3.4 1.7 6.6 3.6 9.3 5.7-2.8 2.1-5.9 4-9.3 5.7-.3-3.8-.3-7.6 0-11.4z', fill: 0.3 }],
  zoomIn: [
    { d: 'M12.1 5.6c.1 4.3.1 8.6-.1 12.9', w: 1.9 },
    { d: 'M5.7 12.1c4.3-.2 8.6-.2 12.7 0', w: 1.9 },
  ],
  zoomOut: [{ d: 'M5.6 12.2c4.4-.2 8.7-.2 12.8-.1', w: 1.9 }],
  wholeGarden: [
    { d: 'M3.6 8.6c0-1.4 0-2.7.1-4 1.3-.1 2.7-.1 4.1 0' },
    { d: 'M16.3 4.5c1.4-.1 2.8-.1 4.1.1.1 1.3.1 2.6 0 4' },
    { d: 'M20.4 15.5c.1 1.3.1 2.7 0 4-1.3.1-2.7.1-4.1 0' },
    { d: 'M7.7 19.6c-1.4.1-2.7 0-4-.1-.1-1.3-.1-2.6 0-4' },
    { d: 'M6.6 15.8c1.6-2.4 3.3-3.6 5.3-3.6 1.8 0 3.6 1.2 5.5 3.6', o: 0.7, fill: 0.14 },
  ],
  // the brush ring turned while a garden opens (ADR 0429): heaviest at its leading end
  opening: [
    { d: 'M15.6 4.6c3 1.4 5.1 4.6 4.9 8.1-.3 4.6-4.2 8-8.8 7.8-4.7-.2-8.2-4-8.1-8.6.1-4.3 3.4-7.9 7.6-8.3', o: 0.35, w: 1.3 },
    { d: 'M11.7 20.5c-4.7-.2-8.2-4-8.1-8.6.1-4.3 3.4-7.9 7.6-8.3', o: 0.65, w: 2.2 },
    { d: 'M3.6 11.9c.1-4.3 3.4-7.9 7.6-8.3', w: 3 },
  ],
  down: [
    { d: 'M12 5.2c.1 4.4.1 8.8 0 13.2' },
    { d: 'M7.4 13.8c1.6 1.5 3.1 3 4.6 4.6 1.5-1.6 3-3.1 4.6-4.6' },
  ],
} satisfies Record<string, IconStroke[]>;

export const LINE_STROKE = 1.75;

/** The revamp's one set of line icons: plain strokes, no fill (docs/research/ui-revamp.md §9.4). */
export const LINE_STROKES = {
  garden: [{ d: 'M4 20h16M8 20c0-4 0-6-3-8 4 0 5.5 2 5.5 5M14 20c0-6 1-9 5-11-5-.5-7.5 3-7 8' }],
  progress: [{ d: 'M4 20h16M7 20v-6M12 20V6M17 20v-9' }],
  calendar: [{ d: 'M5 6h14v14H5ZM5 10.5h14M9 3.5V7M15 3.5V7' }],
  sound: [{ d: 'M4 10v4h3.5L12 18V6L7.5 10ZM15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10' }],
  soundOff: [{ d: 'M4 10v4h3.5L12 18V6L7.5 10ZM16 10l4 4M20 10l-4 4' }],
  more: [{ d: 'M5 12h.01M12 12h.01M19 12h.01', w: 3.2 }],
  sprout: [{ d: 'M12 21v-9M12 13C12 8.5 8.5 6 4 6c0 4.5 3 7 8 7ZM12 11c0-4 3-6.5 8-6.5 0 4.5-3.5 6.5-8 6.5Z' }],
  drop: [{ d: 'M12 3c3.5 4.5 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 2.5-6.5 6-11Z' }],
  pause: [{ d: 'M8.5 5v14M15.5 5v14' }],
  play: [{ d: 'M8 5l11 7-11 7Z' }],
  check: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
  plus: [{ d: 'M12 5v14M5 12h14' }],
  minus: [{ d: 'M5 12h14' }],
  close: [{ d: 'M6.5 6.5l11 11M17.5 6.5l-11 11' }],
  back: [{ d: 'M14.5 6l-6 6 6 6' }],
  forward: [{ d: 'M9.5 6l6 6-6 6' }],
  down: [{ d: 'M7 10l5 5 5-5' }],
  floating: [{ d: 'M4 5h16v14H4ZM12.5 12H17v4h-4.5Z' }],
  book: [{ d: 'M5 4.5h11.5A1.5 1.5 0 0 1 18 6v14H6.5A1.5 1.5 0 0 1 5 18.5ZM9 4.5V20' }],
  save: [{ d: 'M12 4v11M7.5 11l4.5 4.5L16.5 11M5 20h14' }],
  bulb: [{ d: 'M9 18h6M10 21h4M8.5 15C7 14 6 12.2 6 10a6 6 0 0 1 12 0c0 2.2-1 4-2.5 5Z' }],
  bell: [{ d: 'M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15ZM10.5 21h3' }],
  lock: [{ d: 'M7 11h10v9H7ZM9 11V8a3 3 0 0 1 6 0v3' }],
  person: [{ d: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 20c.8-3.5 3.5-5 7-5s6.2 1.5 7 5' }],
  wholeGarden: [{ d: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5' }],
} satisfies Record<string, IconStroke[]>;

export type LineIconName = keyof typeof LINE_STROKES;
export type IconName = keyof typeof ICON_STROKES | LineIconName;

/** Ink names whose line icon has another name. */
const RENAMED = { soundOn: 'sound', drops: 'drop', tick: 'check', zoomIn: 'plus', zoomOut: 'minus', data: 'save' } as const;

const pathSvg = (s: IconStroke) =>
  `<path d="${s.d}"${s.o !== undefined ? ` opacity="${s.o}"` : ''}${s.w !== undefined ? ` stroke-width="${s.w}"` : ''}${
    s.fill ? ` fill="currentColor" fill-opacity="${s.fill}"` : ''
  }/>`;

const svg = (strokes: readonly IconStroke[], cls = 'ink-icon', width = STROKE) =>
  `<svg class="${cls}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${strokes
    .map(pathSvg)
    .join('')}</svg>`;

const INK_ICONS = Object.fromEntries(Object.entries(ICON_STROKES).map(([k, v]) => [k, svg(v)])) as Record<keyof typeof ICON_STROKES, string>;
export const LINE_ICONS = Object.fromEntries(Object.entries(LINE_STROKES).map(([k, v]) => [k, svg(v, 'icon ink-icon', LINE_STROKE)])) as Record<LineIconName, string>;

/** Every name in one set; `lead` says which drawing wins where both have one. */
export function iconSet(lead: 'ink' | 'line'): Record<IconName, string> {
  if (lead === 'ink') return { ...LINE_ICONS, ...INK_ICONS };
  const renamed = Object.fromEntries(Object.entries(RENAMED).map(([ink, line]) => [ink, LINE_ICONS[line]]));
  return { ...INK_ICONS, ...renamed, ...LINE_ICONS };
}

/** Inline SVG markup for every icon. */
export const ICONS = iconSet('line');

/**
 * The sprout mark (ADR 0194): the one small sign beside what begins a planting ("Start studying",
 * "Plant another", "Schedule a session") and what is growing now. It is the sprout icon's own ink
 * strokes with its two leaves washed in sap green, cropped to the glyph, in place of the round red
 * "recording" dot, a generic web trope the owner rejected. Never pulses or glows.
 */
export const MARK_LEAF = '#8b9c5a';
/** the sprout glyph's box inside the 24 grid (x, y, w, h) */
export const MARK_BOX = [5.6, 7.6, 14.8, 14] as const;

export function sproutMarkSvg(cls = ''): string {
  const [stem, right, left, ground] = ICON_STROKES.sprout;
  return (
    `<svg class="sprout-mark${cls ? ` ${cls}` : ''}" viewBox="${MARK_BOX.join(' ')}" width="18" height="17" aria-hidden="true" focusable="false" ` +
    `fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">` +
    `<path class="leaf" d="${right!.d}" fill="${MARK_LEAF}" fill-opacity="0.78"/>` +
    `<path class="leaf" d="${left!.d}" fill="${MARK_LEAF}" fill-opacity="0.66" opacity="0.9"/>` +
    `<path d="${stem!.d}"/><path d="${ground!.d}" opacity="0.55"/></svg>`
  );
}

/** The sprout mark on a canvas (studio): `size` px wide with its top-left at (x, y). */
export function drawSproutMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, ink: string, leaf = MARK_LEAF): void {
  const [bx, by, bw] = MARK_BOX;
  const k = size / bw;
  const [stem, right, left, ground] = ICON_STROKES.sprout;
  ctx.save();
  ctx.translate(x - bx * k, y - by * k);
  ctx.scale(k, k);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = ink;
  for (const [s, fill, o] of [
    [right!, 0.78, 1],
    [left!, 0.66, 0.9],
  ] as const) {
    const p = new Path2D(s.d);
    ctx.globalAlpha = fill * o;
    ctx.fillStyle = leaf;
    ctx.fill(p);
    ctx.globalAlpha = o;
    ctx.stroke(p);
  }
  ctx.globalAlpha = 1;
  ctx.stroke(new Path2D(stem!.d));
  ctx.globalAlpha = 0.55;
  ctx.stroke(new Path2D(ground!.d));
  ctx.restore();
}

/** Draw an icon into a 2D context (studio): `size` px square with its top-left at (x, y). */
export function drawIcon(ctx: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  const strokes: readonly IconStroke[] = name in ICON_STROKES ? ICON_STROKES[name as keyof typeof ICON_STROKES] : LINE_STROKES[name as LineIconName];
  for (const s of strokes) {
    const p = new Path2D(s.d);
    const o = s.o ?? 1;
    if (s.fill) {
      ctx.globalAlpha = s.fill * o;
      ctx.fill(p);
    }
    ctx.globalAlpha = o;
    ctx.lineWidth = s.w ?? STROKE;
    ctx.stroke(p);
  }
  ctx.restore();
}
