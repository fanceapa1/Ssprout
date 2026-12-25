import { describe, expect, it } from 'vitest';
import { waitForVersion } from './health.ts';

const COMMIT = 'abc1234def';
const answers = (...list: Array<Response | Error>) => {
  const asked: string[] = [];
  const fetch = (async (url: URL) => {
    asked.push(url.href);
    const next = list.length > 1 ? list.shift() : list[0];
    if (next instanceof Error) throw next;
    return (next as Response).clone();
  }) as unknown as typeof globalThis.fetch;
  return { fetch, asked, sleep: async () => undefined };
};
const health = (version: string, status = 200) => Response.json({ ok: status === 200, version }, { status });

describe('waiting for the deployed version', () => {
  it('waits out no answer and the version before', async () => {
    const net = answers(new Error('refused'), health('0.1.0+0000000'), health('0.1.0+abc1234'));
    expect(await waitForVersion('https://api.example', COMMIT, net)).toEqual({ ok: true, said: '200, version 0.1.0+abc1234' });
    expect(net.asked).toEqual(Array(3).fill('https://api.example/v1/health'));
  });

  it('gives up and says what it last heard', async () => {
    expect(await waitForVersion('https://api.example', COMMIT, { ...answers(health('0.1.0+0000000')), tries: 3 })).toEqual({ ok: false, said: '200, version 0.1.0+0000000' });
    expect((await waitForVersion('https://api.example', COMMIT, { ...answers(health('x', 503)), tries: 1 })).ok).toBe(false);
  });
});
