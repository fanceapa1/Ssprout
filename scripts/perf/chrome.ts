/** Shared pieces of the performance scripts (docs/systems/performance.md): the pinned visit time and source positions. */
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { BrowserContext } from '@playwright/test';
import { SourceMapConsumer } from 'source-map-js';
import { STORAGE_KEY } from '../../src/core/persistence';
import type { SceneryId } from '../../src/core/sceneries';
import { createDefaultState } from '../../src/core/state';

export interface Script {
  invoker: string;
  fn: string;
  url: string;
  pos: number;
  ms: number;
  at?: string;
}

/** Opens the page at `HH:MM` local time of today: the light's phase is the same in every run. */
export function openAt(hhmm: string): void {
  const [h, m] = hhmm.split(':').map(Number);
  const RealDate = Date;
  const realNow = RealDate.now.bind(RealDate);
  const at = new RealDate(realNow());
  at.setHours(h!, m!, 0, 0);
  const offset = at.getTime() - realNow();
  class AtDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(realNow() + offset);
      else super(...(args as [number]));
    }
    static override now(): number {
      return realNow() + offset;
    }
  }
  globalThis.Date = AtDate as DateConstructor;
}

/** Maps a script position back to source with the build's `.map` files in `dist` (undefined without them). */
export function sourceMapper(dist: string | undefined): (sc: Script) => Promise<string | undefined> {
  const maps = new Map<string, { consumer: SourceMapConsumer; code: string } | null>();
  return async (sc) => {
    if (!dist || !sc.url || sc.pos < 0) return undefined;
    const file = basename(new URL(sc.url).pathname);
    if (!maps.has(file)) {
      try {
        const raw = JSON.parse(await readFile(join(dist, 'assets', `${file}.map`), 'utf8'));
        maps.set(file, { consumer: new SourceMapConsumer(raw), code: await readFile(join(dist, 'assets', file), 'utf8') });
      } catch {
        maps.set(file, null);
      }
    }
    const m = maps.get(file);
    if (!m) return undefined;
    const before = m.code.slice(0, sc.pos);
    const line = before.split('\n').length;
    const column = sc.pos - before.lastIndexOf('\n') - 1;
    const o = m.consumer.originalPositionFor({ line, column });
    return o.source ? `${o.source.replace(/^.*?src\//, 'src/')}:${o.line} ${o.name ?? ''}`.trim() : undefined;
  };
}

/**
 * Puts `scenery` on view from the first task on, as in a person's stored garden. `?scenery=<id>` alone
 * only makes a garden available: without this the page shows the Japanese garden (devlog 262).
 */
export async function viewScenery(ctx: BrowserContext, scenery: string): Promise<void> {
  const doc = JSON.stringify({ ...createDefaultState(Date.now()), scenery: scenery as SceneryId });
  await ctx.addInitScript(([key, value]) => {
    if (location.protocol.startsWith('http') && !localStorage.getItem(key!)) localStorage.setItem(key!, value!);
  }, [STORAGE_KEY, doc]);
}
