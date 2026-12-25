import { describe, expect, it } from 'vitest';
import { createGate } from './gate.ts';
import { createHasher } from './hash.ts';
import { seededRandom, TEST_COST } from './testing.ts';

function held() {
  let open = (): void => undefined;
  const until = new Promise<void>((resolve) => (open = resolve));
  return { open, until };
}

describe('createGate', () => {
  it('runs a few at once, keeps a short line, refuses the rest and recovers', async () => {
    const gate = createGate(2, 1);
    const { open, until } = held();
    let most = 0;
    let now = 0;
    const work = async () => {
      most = Math.max(most, ++now);
      await until;
      now--;
    };
    const three = [gate(work), gate(work), gate(work)];
    await expect(gate(work)).rejects.toMatchObject({ status: 503, code: 'busy', retryAfterSeconds: 5 });
    open();
    await Promise.all(three);
    expect(most).toBe(2);
    await expect(gate(async () => 'free')).resolves.toBe('free');
  });

  it('gives its place back when the work fails', async () => {
    const gate = createGate(1, 0);
    await expect(gate(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    await expect(gate(async () => 1)).resolves.toBe(1);
  });

  it('lets a hasher refuse once and answer again, for names nobody has too', async () => {
    let refuse = true;
    const hasher = createHasher(TEST_COST, seededRandom('gate'), (work) => (refuse ? Promise.reject(new Error('busy')) : work()));
    await expect(hasher.verify(null, 'x')).rejects.toThrow('busy');
    refuse = false;
    await expect(hasher.verify(null, 'x')).resolves.toEqual({ ok: false, rehash: false });
  });
});
