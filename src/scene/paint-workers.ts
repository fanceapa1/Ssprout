/**
 * The page's side of the paint workers (ADR 0426): a small pool that takes `PaintJob`s, the most
 * urgent first. `paintWorkers()` is null until `startPaintWorkers` (main.ts), so unit tests, the
 * studio and a browser without OffscreenCanvas paint on the main thread as before.
 */
import type { PaintJob, SceneMeta } from './paint-jobs';

export type PaintRequest = { type: 'paint'; id: number; job: PaintJob; store: boolean } | { type: 'cancel'; id: number };
export type PaintReply =
  | { type: 'done'; id: number; images: ImageBitmap[]; scene?: SceneMeta }
  | { type: 'stored'; id: number; blobs: Array<Blob | null> }
  | { type: 'failed'; id: number; cancelled: boolean; message: string };

/** Lower runs sooner: the opening's first look, the paintings on view, then what nobody sees yet. */
export const URGENCY = { first: 0, view: 1, ahead: 2 } as const;

export interface RemotePictures {
  images: ImageBitmap[];
  scene?: SceneMeta;
  /** the PNGs for the paint cache, once encoded (empty when not asked for, or when the worker died) */
  stored: Promise<Array<Blob | null>>;
}

export interface PaintTask {
  done: Promise<RemotePictures>;
  /** give the job up: `done` rejects with `PaintJobCancelled` */
  cancel(): void;
}

export class PaintJobCancelled extends Error {}

export interface PaintWorkers {
  /** whether the workers know this scenery's part (its art, sky, light), not a studio's own version of it */
  knows(scenery: string, part: unknown): boolean;
  paint(job: PaintJob, opts: { urgency: number; store?: boolean }): PaintTask;
  stats(): { workers: number; queued: number; running: number; painted: number; failed: number };
}

export interface WorkerLike {
  postMessage(msg: PaintRequest): void;
  addEventListener(type: 'message' | 'error', fn: (e: MessageEvent<PaintReply> | Event) => void): void;
  terminate(): void;
}

export interface PaintWorkersOptions {
  knows: PaintWorkers['knows'];
  create: () => WorkerLike;
  /** how many workers */
  size: number;
}

interface Job {
  id: number;
  request: Extract<PaintRequest, { type: 'paint' }>;
  urgency: number;
  resolve(r: RemotePictures): void;
  reject(e: Error): void;
  stored: (blobs: Array<Blob | null>) => void;
  cancelled: boolean;
}

interface Slot {
  worker: WorkerLike;
  job: Job | null;
}

/** An idle pool keeps one worker after this long: the others' memory goes back. */
const QUIET_MS = 15_000;

export function createPaintWorkers(opts: PaintWorkersOptions): PaintWorkers {
  /** workers start when there is a job no other one is free for */
  const slots: Slot[] = [];
  /** how many may run: one less for each that died */
  let size = opts.size;
  const queue: Job[] = [];
  const counts = { painted: 0, failed: 0 };
  let nextId = 1;
  let quiet: ReturnType<typeof setTimeout> | null = null;

  const free = (): Slot | null => slots.find((s) => !s.job) ?? (slots.length < size ? spawn() : null);

  const pump = () => {
    if (quiet !== null) clearTimeout(quiet);
    quiet = null;
    while (queue.length) {
      // what nobody sees yet paints alone: never beside what someone waits for
      if (queue[0]!.urgency >= URGENCY.ahead && slots.some((s) => s.job)) break;
      const slot = free();
      if (!slot) break;
      slot.job = queue.shift()!;
      slot.worker.postMessage(slot.job.request);
    }
    // no worker is left: the callers paint on the main thread
    if (!slots.length) for (const job of queue.splice(0)) job.reject(new Error('no paint worker'));
    else if (slots.length > 1 && slots.every((s) => !s.job)) quiet = setTimeout(() => slots.splice(1).forEach((s) => s.worker.terminate()), QUIET_MS);
  };

  const spawn = (): Slot | null => {
    let worker: WorkerLike;
    try {
      worker = opts.create();
    } catch {
      size = slots.length;
      return null;
    }
    const slot: Slot = { worker, job: null };
    worker.addEventListener('message', (e) => {
      const msg = (e as MessageEvent<PaintReply>).data;
      const job = slot.job;
      if (!job || msg.id !== job.id) return;
      if (msg.type === 'done') {
        counts.painted++;
        if (job.cancelled) for (const b of msg.images) b.close();
        else job.resolve({ images: msg.images, scene: msg.scene, stored: new Promise((r) => (job.stored = r)) });
        return;
      }
      if (msg.type === 'stored') job.stored(msg.blobs);
      else if (!msg.cancelled) {
        counts.failed++;
        job.reject(new Error(msg.message));
      }
      slot.job = null;
      pump();
    });
    worker.addEventListener('error', () => {
      const i = slots.indexOf(slot);
      if (i < 0) return;
      slots.splice(i, 1);
      size--;
      worker.terminate();
      slot.job?.reject(new Error('paint worker failed'));
      slot.job?.stored([]);
      pump();
    });
    slots.push(slot);
    return slot;
  };

  return {
    knows: opts.knows,
    paint(job, { urgency, store = false }) {
      const id = nextId++;
      let entry!: Job;
      const done = new Promise<RemotePictures>((resolve, reject) => {
        entry = { id, request: { type: 'paint', id, job, store }, urgency, resolve, reject, stored: () => {}, cancelled: false };
      });
      const at = queue.findIndex((q) => q.urgency > urgency);
      queue.splice(at < 0 ? queue.length : at, 0, entry);
      pump();
      return {
        done,
        cancel() {
          if (entry.cancelled) return;
          entry.cancelled = true;
          const i = queue.indexOf(entry);
          if (i >= 0) queue.splice(i, 1);
          else slots.find((s) => s.job === entry)?.worker.postMessage({ type: 'cancel', id });
          entry.reject(new PaintJobCancelled('paint job cancelled'));
        },
      };
    },
    stats: () => ({ workers: slots.length, queued: queue.length, running: slots.filter((s) => s.job).length, ...counts }),
  };
}

let shared: PaintWorkers | null = null;

/** The app's paint workers, or null: paint on this thread. */
export const paintWorkers = (): PaintWorkers | null => shared;

/** Start the app's workers (once, first thing in the boot). False where the browser cannot paint in a worker. */
export function startPaintWorkers(knows: PaintWorkers['knows']): boolean {
  if (shared) return true;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return false;
  shared = createPaintWorkers({
    knows,
    // the opening's jobs side by side; a fourth worker made no opening faster (devlog 262)
    size: Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)),
    create: () => new Worker(new URL('./paint-worker.ts', import.meta.url), { type: 'module', name: 'garden-paint' }) as unknown as WorkerLike,
  });
  return true;
}
