import { makeTexture, type Texture, type TextureId } from './textures';

/** Where the backend gets its textures: from a worker while the page plays, at once in an offline render. */
export interface TextureSource {
  get(id: TextureId, done: (texture: Texture) => void): void;
  close(): void;
}

/** Builds in the caller's thread, right away: offline renders and tests. */
export function directTextures(seed: number | string, sampleRate: number): TextureSource {
  return { get: (id, done) => done(makeTexture(id, seed, sampleRate)), close: () => undefined };
}

export interface WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: unknown) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

const createWorker = (): WorkerLike =>
  new Worker(new URL('./texture-worker.ts', import.meta.url), { type: 'module', name: 'garden-sound' }) as unknown as WorkerLike;

/**
 * Builds in a worker, so turning the sound on never holds up the page. The worker goes once
 * nothing waits; if it cannot start, the textures are built here, one per task.
 */
export function workerTextures(seed: number | string, sampleRate: number, create: () => WorkerLike = createWorker): TextureSource {
  const waiting = new Map<TextureId, (texture: Texture) => void>();
  let worker: WorkerLike | null = null, failed = false, closed = false;

  const here = () => {
    for (const [id, done] of [...waiting]) {
      waiting.delete(id);
      setTimeout(() => { if (!closed) done(makeTexture(id, seed, sampleRate)); }, 0);
    }
  };
  const drop = () => { worker?.terminate(); worker = null; };
  const start = () => {
    try {
      worker = create();
    } catch {
      failed = true;
      return;
    }
    worker.onmessage = ({ data }: MessageEvent<{ id: TextureId; texture: Texture }>) => {
      const done = waiting.get(data.id);
      waiting.delete(data.id);
      if (waiting.size === 0) drop();
      if (!closed) done?.(data.texture);
    };
    worker.onerror = () => { failed = true; drop(); here(); };
  };

  return {
    get(id, done) {
      waiting.set(id, done);
      if (!failed && !worker) start();
      if (failed) here();
      else worker!.postMessage({ id, seed, sampleRate });
    },
    close() { closed = true; waiting.clear(); drop(); },
  };
}
