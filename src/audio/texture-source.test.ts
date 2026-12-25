import { describe, expect, it, vi } from 'vitest';
import { directTextures, workerTextures, type WorkerLike } from './texture-source';
import { makeTexture, type Texture } from './textures';

function fakeWorker() {
  const sent: { id: string }[] = [];
  let ended = 0;
  const worker: WorkerLike = { onmessage: null, onerror: null, postMessage: (m) => void sent.push(m as { id: string }), terminate: () => void ended++ };
  return { worker, sent, ended: () => ended };
}

describe('where textures are built (ADR 0451)', () => {
  it('in an offline render: here and now', () => {
    let got: Texture | null = null;
    directTextures(1, 16000).get('brown', (x) => { got = x; });
    expect(got).toEqual(makeTexture('brown', 1, 16000));
  });

  it('in the page: in one worker, which goes when nothing waits', () => {
    const f = fakeWorker();
    const create = vi.fn(() => f.worker);
    const source = workerTextures(1, 16000, create), done: string[] = [];
    source.get('pond', () => done.push('pond'));
    source.get('air', () => done.push('air'));
    expect(create).toHaveBeenCalledTimes(1);
    expect(f.sent.map((m) => m.id)).toEqual(['pond', 'air']);
    f.worker.onmessage!({ data: { id: 'pond', texture: {} } } as MessageEvent);
    expect(f.ended()).toBe(0);
    f.worker.onmessage!({ data: { id: 'air', texture: {} } } as MessageEvent);
    expect(done).toEqual(['pond', 'air']);
    expect(f.ended()).toBe(1);
  });

  it('where a worker cannot start, or fails: built here all the same', () => {
    vi.useFakeTimers();
    try {
      const done: string[] = [];
      workerTextures(1, 16000, () => { throw new Error('no workers'); }).get('brown', () => done.push('refused'));
      const f = fakeWorker(), source = workerTextures(1, 16000, () => f.worker);
      source.get('brown', () => done.push('failed'));
      f.worker.onerror!(new Error('gone'));
      expect(done).toEqual([]);
      vi.runAllTimers();
      expect(done).toEqual(['refused', 'failed']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closed: nothing arrives any more', () => {
    const f = fakeWorker(), source = workerTextures(1, 16000, () => f.worker);
    let got = 0;
    source.get('pond', () => got++);
    source.close();
    f.worker.onmessage?.({ data: { id: 'pond', texture: {} } } as MessageEvent);
    expect(got).toBe(0);
    expect(f.ended()).toBe(1);
  });
});
