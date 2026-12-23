import type { AnyCanvas } from './canvas';

/** A finished picture a frame blits. */
export type Picture = AnyCanvas | ImageBitmap;

/**
 * A painted canvas as a bitmap (the canvas is spent). A small painted canvas lives in main memory
 * and is uploaded to the GPU again for every frame that blits it; a bitmap stays there (ADR 0427).
 */
export function sealed(canvas: AnyCanvas): Picture {
  return 'transferToImageBitmap' in canvas ? canvas.transferToImageBitmap() : canvas;
}
