/**
 * Waits until an API answers `/v1/health` with the version of a commit: node deploy/health.ts <address> <commit>.
 * A replaced function can answer for about a minute more, so an old version is waited out.
 */
import { pathToFileURL } from 'node:url';

export interface WaitOptions {
  tries?: number;
  pauseMs?: number;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
}

export async function waitForVersion(base: string, commit: string, options: WaitOptions = {}): Promise<{ ok: boolean; said: string }> {
  const { tries = 24, pauseMs = 10_000, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = options;
  const want = `+${commit.slice(0, 7)}`;
  let said = 'no answer';
  for (let i = 0; i < tries; i++) {
    if (i > 0) await sleep(pauseMs);
    try {
      const res = await fetch(new URL('/v1/health', base), { signal: AbortSignal.timeout(10_000), redirect: 'error' });
      const body = (await res.json().catch(() => null)) as { ok?: unknown; version?: unknown } | null;
      said = `${res.status}, version ${String(body?.version ?? 'unknown')}`;
      if (res.status === 200 && body?.ok === true && typeof body.version === 'string' && body.version.endsWith(want)) return { ok: true, said };
    } catch (error) {
      const { message, cause } = error as Error & { cause?: { code?: string } };
      said = `no answer (${cause?.code ?? message})`;
    }
  }
  return { ok: false, said };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, commit, tries] = process.argv.slice(2);
  if (!base || !commit) throw new Error('usage: node deploy/health.ts <address> <commit> [tries]');
  const { ok, said } = await waitForVersion(base, commit, tries ? { tries: Number(tries) } : {});
  console.log(ok ? `healthy: ${said}` : `not healthy: ${said}, expected a version ending in +${commit.slice(0, 7)}`);
  process.exitCode = ok ? 0 : 1;
}
