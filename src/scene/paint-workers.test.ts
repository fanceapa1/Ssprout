import { describe, expect, it, vi } from 'vitest';
import type { PaintJob } from './paint-jobs';
import { PaintJobCancelled, URGENCY, createPaintWorkers, type PaintReply, type PaintRequest, type WorkerLike } from './paint-workers';

const paper = (w: number): PaintJob => ({ kind: 'paper', w, h: 1, seed: 1, options: {} });
const bitmap = () => ({ close: vi.fn() }) as unknown as ImageBitmap & { close: ReturnType<typeof vi.fn> };

function fakeWorkers() {
  const made: Array<{ got: PaintRequest[]; reply(r: PaintReply): void; die(): void; terminated: boolean }> = [];
  const create = (): WorkerLike => {
    const on: Record<string, Array<(e: never) => void>> = { message: [], error: [] };
    const w = {
      got: [] as PaintRequest[],
      reply: (r: PaintReply) => on.message!.forEach((fn) => fn({ data: r } as never)),
      die: () => on.error!.forEach((fn) => fn({} as never)),
      terminated: false,
    };
    made.push(w);
    return { postMessage: (m) => void w.got.push(m), addEventListener: (type, fn) => void on[type]!.push(fn as never), terminate: () => void (w.terminated = true) };
  };
  return { made, create };
}

const pool = (size: number) => {
  const f = fakeWorkers();
  return { ...f, workers: createPaintWorkers({ size, create: f.create, knows: () => true }) };
};
const widths = (got: PaintRequest[]) => got.map((m) => (m.type === 'paint' && m.job.kind === 'paper' ? m.job.w : m.type));

describe('paint workers (ADR 0426)', () => {
  it('gives a free worker the most urgent job, in order within an urgency', () => {
    const { made, workers } = pool(1);
    for (const [w, urgency] of [[1, URGENCY.ahead], [2, URGENCY.ahead], [3, URGENCY.view], [4, URGENCY.first]] as const) workers.paint(paper(w), { urgency });
    for (let i = 0; i < 4; i++) {
      const last = made[0]!.got.at(-1)!;
      made[0]!.reply({ type: 'done', id: last.id, images: [] });
      made[0]!.reply({ type: 'stored', id: last.id, blobs: [] });
    }
    expect(widths(made[0]!.got)).toEqual([1, 4, 3, 2]);
  });

  it('paints what nobody sees yet alone, once nothing else is under way', () => {
    const { made, workers } = pool(3);
    workers.paint(paper(1), { urgency: URGENCY.view });
    workers.paint(paper(2), { urgency: URGENCY.ahead });
    workers.paint(paper(3), { urgency: URGENCY.ahead });
    expect(made).toHaveLength(1);
    made[0]!.reply({ type: 'done', id: 1, images: [] });
    made[0]!.reply({ type: 'stored', id: 1, blobs: [] });
    expect(widths(made[0]!.got)).toEqual([1, 2]);
    // something to see comes meanwhile: it does not wait for the one under way
    workers.paint(paper(4), { urgency: URGENCY.view });
    expect(widths(made[1]!.got)).toEqual([4]);
  });

  it('hands the pictures over at once and the encoded ones later; the worker is busy until then', async () => {
    const { made, workers } = pool(1);
    const a = workers.paint(paper(1), { urgency: 0, store: true });
    workers.paint(paper(2), { urgency: 0 });
    const image = bitmap();
    made[0]!.reply({ type: 'done', id: 1, images: [image] });
    const got = await a.done;
    expect(got.images).toEqual([image]);
    expect(widths(made[0]!.got)).toEqual([1]);
    const blob = new Blob(['x']);
    made[0]!.reply({ type: 'stored', id: 1, blobs: [blob] });
    expect(await got.stored).toEqual([blob]);
    expect(widths(made[0]!.got)).toEqual([1, 2]);
  });

  it('cancels a waiting job without running it and tells the worker about a running one', async () => {
    const { made, workers } = pool(1);
    const running = workers.paint(paper(1), { urgency: 0 });
    const waiting = workers.paint(paper(2), { urgency: 0 });
    waiting.cancel();
    running.cancel();
    await expect(waiting.done).rejects.toBeInstanceOf(PaintJobCancelled);
    await expect(running.done).rejects.toBeInstanceOf(PaintJobCancelled);
    expect(widths(made[0]!.got)).toEqual([1, 'cancel']);
    // it had finished meanwhile: its pictures are freed
    const image = bitmap();
    made[0]!.reply({ type: 'done', id: 1, images: [image] });
    expect(image.close).toHaveBeenCalled();
  });

  it('rejects a failed job and keeps the worker; a dead worker rejects its job and the rest goes on', async () => {
    const { made, workers } = pool(2);
    const a = workers.paint(paper(1), { urgency: 0 });
    const b = workers.paint(paper(2), { urgency: 0 });
    const c = workers.paint(paper(3), { urgency: 0 });
    made[0]!.reply({ type: 'failed', id: 1, cancelled: false, message: 'boom' });
    await expect(a.done).rejects.toThrow('boom');
    made[1]!.die();
    await expect(b.done).rejects.toThrow('worker failed');
    expect(made[1]!.terminated).toBe(true);
    expect(widths(made[0]!.got)).toEqual([1, 3]);
    made[0]!.die();
    await expect(c.done).rejects.toThrow('worker failed');
    await expect(workers.paint(paper(4), { urgency: 0 }).done).rejects.toThrow('no paint worker');
  });
});
