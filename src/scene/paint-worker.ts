/**
 * The paint worker (ADR 0426): runs `paint-jobs.ts` off the main thread, sends the pictures back as
 * bitmaps at once, then the PNGs the paint cache keeps.
 */
import { encodePng } from '../paint/persist';
import { checkPictures } from '../paint/sound';
import { runPaintJob } from './paint-jobs';
import type { PaintReply, PaintRequest } from './paint-workers';

interface WorkerScope {
  postMessage(msg: PaintReply, transfer?: Transferable[]): void;
  addEventListener(type: 'message', fn: (e: MessageEvent<PaintRequest>) => void): void;
}
const scope = self as unknown as WorkerScope;
const cancelled = new Set<number>();
checkPictures();

const { port1, port2 } = new MessageChannel();
let turn: (() => void) | null = null;
port1.onmessage = () => turn?.();
/** one job at a time, so one waiter; a posted message lets a cancel in first */
const yieldTo = () =>
  new Promise<void>((done) => {
    turn = done;
    port2.postMessage(0);
  });

scope.addEventListener('message', (e) => {
  const msg = e.data;
  if (msg.type === 'cancel') return void cancelled.add(msg.id);
  void paint(msg.id, msg);
});

async function paint(id: number, { job, store }: Extract<PaintRequest, { type: 'paint' }>): Promise<void> {
  try {
    const res = await runPaintJob(job, { cancelled: () => cancelled.has(id), yieldTo });
    // a copy when the canvas is encoded afterwards, else the canvas's own pixels
    const keep = store ? res.store : [];
    const images = await Promise.all(res.images.map((c) => (keep.includes(c) || !('transferToImageBitmap' in c) ? createImageBitmap(c) : c.transferToImageBitmap())));
    scope.postMessage({ type: 'done', id, images, ...(res.scene ? { scene: res.scene } : {}) }, images);
    const blobs: Array<Blob | null> = [];
    for (const c of keep) blobs.push(c && (await encodePng(c).catch(() => null)));
    scope.postMessage({ type: 'stored', id, blobs });
  } catch (err) {
    scope.postMessage({ type: 'failed', id, cancelled: cancelled.has(id), message: String(err) });
  } finally {
    cancelled.delete(id);
  }
}
