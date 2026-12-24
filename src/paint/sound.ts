/**
 * Can this picture be trusted? (ADR 0426, docs/systems/paint.md › Checked before it is stored.) Only what
 * is certain counts: its canvas drops clipped washes, was lost, or is wholly bare. A wash that leaves no trace
 * says nothing: it may lie off the crop, under later paint, or be very pale.
 */
import { makeCanvas, PAINTED_ON, type AnyCanvas, type Ctx2D } from './canvas';

/** `clip`: this canvas drops `multiply` under a clip; `lost`: its pixels are gone; `bare`: nothing is on it. */
export type FaultKind = 'clip' | 'lost' | 'bare';

export interface Fault {
  kind: FaultKind;
  /** for the console and the readout */
  detail: string;
}

export class PaintFault extends Error {
  readonly fault: Fault;
  constructor(fault: Fault) {
    super(`${fault.kind}: ${fault.detail}`);
    this.fault = fault;
  }
}

/** Nothing usable came out: only then is a smaller picture better. */
export const unusable = (f: Fault): boolean => f.kind !== 'clip';

type Losable = Ctx2D & { isContextLost?: () => boolean };

/**
 * Lay a wash with `multiply` under a wandering clip over the whole of `ctx`'s canvas, read it back and
 * leave the canvas clear, as it was. Null when it came out right, else what was read (161 is right, 236 is no wash).
 */
export function tryClippedWash(ctx: Ctx2D): string | null {
  const { width: w, height: h } = ctx.canvas;
  if (w < 32 || h < 32) return null;
  const wash = makeCanvas(64, 64);
  const g = wash.getContext('2d', PAINTED_ON) as Ctx2D;
  g.fillStyle = 'rgba(120,60,30,0.6)';
  g.fillRect(0, 0, 64, 64);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#ece4d5';
  ctx.fillRect(0, 0, w, h);
  ctx.beginPath();
  for (let i = 0; i < 240; i++) {
    const a = (i / 240) * Math.PI * 2;
    const r = 0.36 + 0.03 * Math.sin(a * 23) + 0.02 * Math.sin(a * 57);
    ctx.lineTo(w * (0.5 + Math.cos(a) * r), h * (0.5 + Math.sin(a) * r));
  }
  ctx.closePath();
  ctx.clip();
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(wash as CanvasImageSource, 0, 0, w, h);
  ctx.restore();
  const { data } = ctx.getImageData(0, h >> 1, w, 1);
  const red = (x: number) => data[Math.floor(x * w) * 4]!;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.restore();
  return [0.3, 0.5, 0.7].every((x) => Math.abs(red(x) - 161) <= 8) ? null : String(red(0.5));
}

let on = false;

/** Look at every picture from now on: the app and its paint workers do; studios and pinned hashes go without. */
export function checkPictures(yes = true): void {
  on = yes;
}

/** Try a canvas before it is painted on; the answer gives the verdict once it is. Null while nobody checks. */
export function watchPicture(canvas: AnyCanvas): ((opts?: { mayBeBare?: boolean }) => Fault | null) | null {
  if (!on) return null;
  const size = `${canvas.width}x${canvas.height}`;
  let lost = false;
  (canvas as Partial<EventTarget>).addEventListener?.('contextlost', () => (lost = true));
  let dropped: string | null = null;
  try {
    dropped = tryClippedWash(canvas.getContext('2d', PAINTED_ON) as Ctx2D);
  } catch {
    // no context, or no memory to read it: the painter runs into the same
  }
  return ({ mayBeBare = false } = {}) => {
    try {
      const ctx = canvas.getContext('2d') as Losable | null;
      if (lost || !ctx || ctx.isContextLost?.()) return { kind: 'lost', detail: size };
      if (!mayBeBare && isBare(ctx, canvas.width, canvas.height)) return { kind: 'bare', detail: size };
    } catch (err) {
      return { kind: 'lost', detail: `${size}, ${String(err)}` };
    }
    return dropped === null ? null : { kind: 'clip', detail: `${size}, ${dropped} for 161` };
  };
}

/** Whether 24 rows of it hold no paint at all: clear, or pure white. */
function isBare(ctx: Ctx2D, w: number, h: number): boolean {
  for (let k = 0; k < 24; k++) {
    const { data } = ctx.getImageData(0, Math.min(h - 1, Math.floor(((k + 0.5) / 24) * h)), w, 1);
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 0 && Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < 255) return false;
  }
  return true;
}

/** What went wrong on this page, for the readout (`?dev&paintinfo`). */
const log: string[] = [];
export function noteFault(what: string): void {
  log.push(what);
  if (log.length > 20) log.shift();
}
export const paintFaults = (): readonly string[] => log;
