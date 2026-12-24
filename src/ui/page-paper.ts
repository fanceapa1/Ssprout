import { paperTexture } from '../paint/paper';
import { blobUrl } from './blob-url';
import { URGENCY, paintWorkers } from '../scene/paint-workers';

/**
 * The page's paper (ADR 0132): the same washi as the garden's `paper` layer — `paperTexture`
 * from src/paint/paper.ts, same seed, one grain texel per CSS pixel — as a tile under the whole
 * document, so the UI below the garden sits on the paper the painting dissolves into. No second
 * tint: the tile is the washi colour with grain only (no mottle, no vignette, so it repeats
 * seamlessly) and the painting itself is never filled with it (ADR 0021).
 */
export const PAGE_PAPER_TILE = 512;

let installed = false;
const TILE = { mottle: 0, vignette: 0, grainScale: 1 } as const;

/**
 * A short `blob:` URL for the tile's PNG data URL (the data URL itself where blobs are missing).
 * Every restyle of an element using `var(--page-paper)` re-parses the value: ~550 KB inline cost
 * Begin's click tens of ms (devlog 99).
 */
export function paperUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return dataUrl;
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return blobUrl(bytes, 'image/png') ?? dataUrl;
}

/** The tile from a paint worker (ADR 0426), or made here when there is none. */
export async function layPagePaper(doc: Document = document, seed = 1): Promise<void> {
  if (installed) return;
  const task = paintWorkers()?.paint({ kind: 'paper', w: PAGE_PAPER_TILE, h: PAGE_PAPER_TILE, seed, options: TILE }, { urgency: URGENCY.view, store: true });
  const tile = await task?.done.catch(() => null);
  tile?.images.forEach((i) => i.close());
  const [blob] = (await tile?.stored) ?? [];
  if (!blob) return void installPagePaper(doc, seed);
  doc.documentElement.style.setProperty('--page-paper', `url("${URL.createObjectURL(blob)}")`);
  installed = true;
}

/** Generate the tile and set `--page-paper` on :root. Runs once; harmless without a canvas. */
export function installPagePaper(doc: Document = document, seed = 1): boolean {
  if (installed) return true;
  try {
    const tile = paperTexture(PAGE_PAPER_TILE, PAGE_PAPER_TILE, seed, TILE);
    const out = doc.createElement('canvas');
    out.width = PAGE_PAPER_TILE;
    out.height = PAGE_PAPER_TILE;
    const ctx = out.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(tile as CanvasImageSource, 0, 0);
    const url = paperUrl(out.toDataURL('image/png'));
    doc.documentElement.style.setProperty('--page-paper', `url("${url}")`);
    installed = true;
    return true;
  } catch {
    return false;
  }
}
