import { extendDebug } from '../dev/debug';
import { gpuEpoch } from '../paint/gpu-loss';
import { paintFaults } from '../paint/sound';
import type { SceneGeometry, Slot } from './geometry';
import { paintWorkers, type PaintWorkers } from './paint-workers';
import type { PrepaintStats, SceneStats, SceneSystem } from './system';

declare module '../dev/debug' {
  interface SproutDebug {
    /** Scene geometry slots (world units). */
    slots(): Slot[];
    /** Paint counters and per-step timings of the last background paint. */
    sceneStats(): SceneStats;
    /** Resolves when no background repaint is pending. */
    scenePainted(): Promise<void>;
    /** Daylight skies: plates painted, composites built, ms spent painting skies. */
    skyStats(): ReturnType<SceneSystem['skyStats']>;
    /** The camera's detail painting (its view, painting, fade-in) and the whole-world extension. */
    sceneDetail(): ReturnType<SceneSystem['detailStats']>;
    /** Gardens not on view pre-painted into the paint cache: painted, found stored, cancelled, CPU (ADR 0339). */
    scenePrepaint(): PrepaintStats;
    /** What came out wrong when it was painted (ADR 0426); empty: nothing did. */
    paintFaults(): readonly string[];
    /** Paint the garden on view for a window of this size, off the stage: why it could not be trusted, or null (ADR 0426). */
    paintCheck(w: number, h: number, dpr: number): Promise<string | null>;
    /** How often what was composed on the GPU has been made again (ADR 0431). */
    gpuEpoch(): number;
    /** The paint workers: how many, jobs waiting, running, painted, failed (ADR 0426); null: the main thread paints. */
    paintWorkers(): ReturnType<PaintWorkers['stats']> | null;
  }
}

/** `?dev` hooks for the scene (e2e tests, perf review). */
export function installSceneDebug(system: SceneSystem, scene: SceneGeometry): void {
  extendDebug({
    slots: () => scene.slots.map((s) => ({ ...s })),
    sceneStats: () => system.stats(),
    scenePainted: () => system.whenPainted(),
    skyStats: () => system.skyStats(),
    sceneDetail: () => system.detailStats(),
    scenePrepaint: () => system.prepaintStats(),
    paintFaults,
    paintCheck: async (w, h, dpr) => (await system.checkFor(w, h, dpr))?.kind ?? null,
    gpuEpoch,
    paintWorkers: () => paintWorkers()?.stats() ?? null,
  });
}
