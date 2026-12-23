import { blobUrl } from './blob-url';
import { SHEET, grainOffset, sheetMaskSvg, sheetShadowSvg, svgData, type SheetStrength } from './backdrop-sheet';
import type { NearView } from './near-view';

/**
 * A backdrop behind a dock section (ADR 0208): a leaf of the page's own washi, lifted a little
 * lighter, with a torn edge (an SVG mask) and a pooled wash under it (an SVG background). The two
 * images are drawn for the section's size in CSS pixels, so the tear never stretches. They are drawn
 * again only when the section's size changes (a ResizeObserver, coalesced into one frame): content
 * growing, the waiting card arriving, a resize. Nothing repaints per frame or on scroll.
 * With `near` (ADR 0225) a drawing waits for the garden's first paint, then for the section to near
 * the window or an idle moment, whichever comes first.
 *
 * Markup, the section's first child, behind its content:
 *   div.backdrop[data-strength][data-paints] > div.backdrop-shadow + div.backdrop-leaf
 */
export interface Backdrop {
  readonly el: HTMLElement;
  readonly strength: SheetStrength;
  /** draw now if the size changed (normally scheduled on its own) */
  layout(): void;
  /** how many times the images were drawn */
  paints(): number;
  /** resolves once the images last drawn are on the page */
  settled(): Promise<void>;
  dispose(): void;
}

export interface BackdropOptions {
  seed: string;
  strength?: SheetStrength;
  /** defer the drawing until the section nears the window (ADR 0225); without it, the next frame */
  near?: NearView | null;
}

export function createBackdrop(host: HTMLElement, opts: BackdropOptions): Backdrop {
  const strength = opts.strength ?? 'leaf';
  const style = SHEET[strength];
  const doc = host.ownerDocument;
  const el = doc.createElement('div');
  el.className = 'backdrop';
  el.setAttribute('aria-hidden', 'true');
  el.dataset.strength = strength;
  const shadow = doc.createElement('div');
  shadow.className = 'backdrop-shadow';
  const leaf = doc.createElement('div');
  leaf.className = 'backdrop-leaf';
  el.append(shadow, leaf);
  const g = grainOffset(opts.seed);
  el.style.setProperty('--sheet-grain', `${-g.x}px ${-g.y}px`);
  el.style.setProperty('--sheet-lift', String(style.lift));
  host.prepend(el);

  let w = 0;
  let h = 0;
  let count = 0;
  let raf: number | null = null;
  let disposed = false;
  let shown: Promise<void> = Promise.resolve();
  /** the images on the page, held so CSS finds them loaded */
  let held: HTMLImageElement[] = [];

  /** Put a drawing's images on the page; the last one stays, stretched, until they have loaded. */
  function put(mask: string, wash: string, size: string): void {
    const show = (m: string, s: string) => {
      el.style.setProperty('--sheet-mask', m);
      el.style.setProperty('--sheet-shadow', s);
      el.dataset.paints = String(count);
      el.dataset.size = size;
    };
    // jsdom has blob URLs but loads no images
    const loads = typeof Image === 'function' && 'decode' in Image.prototype;
    const next = loads ? [blobUrl(mask), blobUrl(wash)].filter((u) => u !== null) : [];
    if (next.length < 2) return show(svgData(mask), svgData(wash));
    const drop = (list: string[]) => list.forEach((u) => URL.revokeObjectURL(u));
    // `load`, not `decode()`: that one waits for a frame, and a tab in the background gets none
    const images = next.map(() => new Image());
    const load = (image: HTMLImageElement, i: number) =>
      new Promise<void>((done) => {
        image.onload = image.onerror = () => done();
        image.src = next[i]!;
      });
    shown = Promise.all(images.map(load)).then(() => {
      if (disposed || size !== `${w}x${h}`) return drop(next); // a later size is on its way
      show(`url("${next[0]}")`, `url("${next[1]}")`);
      drop(held.map((image) => image.src));
      held = images;
    });
  }

  function layout(): void {
    raf = null;
    if (disposed) return;
    const nw = Math.round(host.offsetWidth);
    const nh = Math.round(host.offsetHeight);
    if (nw <= 0 || nh <= 0 || (nw === w && nh === h)) return;
    w = nw;
    h = nh;
    // a narrow sheet (a phone) casts a shallower wash: the same weight would read heavy beside it
    const st = w < 520 ? { ...style, depth: style.depth * 0.66 } : style;
    count++;
    put(sheetMaskSvg(opts.seed, w, h, st), sheetShadowSvg(opts.seed, w, h, st), `${w}x${h}`);
  }
  const schedule = () => {
    if (disposed) return;
    if (opts.near) return opts.near.request(host, layout);
    if (raf !== null) return;
    raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(layout) : (layout(), null);
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
  ro?.observe(host);
  schedule();

  return {
    el,
    strength,
    layout,
    paints: () => count,
    settled: () => shown,
    dispose() {
      disposed = true;
      if (raf !== null) cancelAnimationFrame(raf);
      ro?.disconnect();
      for (const image of held) URL.revokeObjectURL(image.src);
      el.remove();
    },
  };
}
