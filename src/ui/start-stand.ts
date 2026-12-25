import type { PlantFrame } from '../plants/view';
import { h } from './dom';
import { previewPixels, type PreviewCache, type PreviewOptions } from './previews';
import { plantScale, shelfScale, standIn } from './shelf';

/**
 * What stands on the line above the panel's footer, in the room the questions leave: on a phone some of
 * the plants this time can grow, elsewhere the chosen plant. Decoration: the plants' own cards say it all.
 */
export interface StartStand {
  readonly el: HTMLElement;
  /** painted plants, the chosen one first */
  plants(list: readonly StandPlant[]): void;
  /** one plant alone, or the bare plot where it will stand */
  portrait(speciesId: string | null): void;
  dispose(): void;
}

export interface StandPlant {
  id: string;
  canvas: HTMLCanvasElement;
  frame: PlantFrame;
}

const PORTRAIT = { w: 256, h: 216 };
/** less room than this stays empty */
const LEAST = 84;
const TALLEST = 150;
const GAP = 10;

export function createStartStand(previews: PreviewCache, onclick: () => void): StartStand {
  const el = h('div.start-stand', { 'aria-hidden': 'true', onclick });
  const dpr = (): number => Math.min(2, window.devicePixelRatio || 1);
  let draw: () => void = () => undefined;
  let shown = '';

  function put(key: string, make: () => HTMLElement[]): void {
    if (key === shown) return;
    shown = key;
    el.replaceChildren(...make());
  }

  function row(list: readonly StandPlant[]): void {
    const [W, H] = [el.clientWidth, el.clientHeight];
    if (H < LEAST || list.length === 0) return put('', () => []);
    const room = { w: 150, h: Math.min(TALLEST, H - 14) };
    const wide = (n: number): number => {
      const s = shelfScale(list.slice(0, n).map((p) => p.frame), room);
      return list.slice(0, n).reduce((sum, p) => sum + ((p.frame.right - p.frame.left) / p.frame.scale) * plantScale(p.frame, s, dpr()) + 20 + GAP, 0);
    };
    let n = Math.min(5, list.length);
    while (n > 1 && wide(n) > W) n--;
    const some = list.slice(0, n);
    const scale = shelfScale(some.map((p) => p.frame), room);
    put(JSON.stringify([some.map((p) => p.id), scale]), () =>
      some.map((p) => {
        const canvas = h('canvas.plant-preview', { width: p.canvas.width, height: p.canvas.height });
        canvas.getContext('2d')?.drawImage(p.canvas, 0, 0);
        const box = h('span.picture', {}, canvas);
        standIn(box, canvas, p.frame, plantScale(p.frame, scale, dpr()), 0);
        return box;
      }),
    );
  }

  function alone(id: string | null): void {
    const H = el.clientHeight;
    if (H < LEAST) return put('', () => []);
    const opts: PreviewOptions = { ...PORTRAIT, dpr: dpr(), seed: `preview:${id}` };
    const drawn = (): boolean => !!id && previews.frame(id, opts) !== null;
    put(JSON.stringify([id, H, drawn()]), () => {
      const canvas = h('canvas.plant-preview', previewPixels(opts));
      const box = h('span.picture', {}, canvas);
      const frame = id && previews.paintReady(canvas, id, opts) ? previews.frame(id, opts) : null;
      if (frame) {
        const tall = (frame.bottom - frame.top) / dpr();
        standIn(box, canvas, frame, (frame.scale / dpr()) * Math.min(1, (H - 14) / tall), 0);
        return [box];
      }
      previews.paintPlot(canvas, opts);
      if (id) void previews.whenReady(id, opts).then(() => draw(), () => undefined);
      Object.assign(box.style, { width: `${PORTRAIT.w}px`, height: `${Math.min(H, PORTRAIT.h)}px` });
      Object.assign(canvas.style, { width: `${PORTRAIT.w}px`, height: `${PORTRAIT.h}px`, left: '0', bottom: '0' });
      return [box];
    });
  }

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => draw());
  observer?.observe(el);
  const show = (fn: () => void): void => {
    draw = fn;
    fn();
  };
  return {
    el,
    plants: (list) => show(() => row(list)),
    portrait: (id) => show(() => alone(id)),
    dispose: () => observer?.disconnect(),
  };
}
