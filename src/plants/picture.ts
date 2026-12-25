import { makeCanvas, PAINTED_ON } from '../paint/canvas';
import { sealed, type Picture } from '../paint/seal';

/**
 * Pictures that stand still on the page (a card's plant). A browser that loses its GPU process clears every
 * canvas of the page, also those in main memory, and only the bitmap made of one stays (ADR 0431): so the
 * bitmap is what is shown, and shown again when the canvas comes back.
 */
const kept = new WeakMap<HTMLCanvasElement, Picture>();
const shown = new WeakMap<HTMLCanvasElement, Picture>();

/** Keep a finished picture that is only shown later. */
export function keepPicture(source: HTMLCanvasElement): Picture {
  let picture = kept.get(source);
  if (!picture) {
    const copy = makeCanvas(source.width, source.height);
    copy.getContext('2d', PAINTED_ON)?.drawImage(source, 0, 0);
    kept.set(source, (picture = sealed(copy)));
  }
  return picture;
}

function lay(target: HTMLCanvasElement, picture: Picture): boolean {
  if (target.width !== picture.width) target.width = picture.width;
  if (target.height !== picture.height) target.height = picture.height;
  const ctx = target.getContext('2d', PAINTED_ON);
  if (!ctx) return false;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(picture, 0, 0);
  return true;
}

/** Show a finished picture (`source` does not change any more) on `target`, at its size, from now on. */
export function showPicture(target: HTMLCanvasElement, source: HTMLCanvasElement): boolean {
  const picture = keepPicture(source);
  if (!shown.has(target)) target.addEventListener('contextrestored', () => lay(target, shown.get(target)!));
  shown.set(target, picture);
  return lay(target, picture);
}
