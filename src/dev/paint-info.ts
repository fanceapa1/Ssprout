/**
 * `?dev&paintinfo`: what a phone's owner can read out or photograph when a picture looks wrong
 * (ADR 0426, docs/systems/paint.md › Readout). A tap reads it again.
 */
import { makeCanvas, PAINTED_ON, type Ctx2D } from '../paint/canvas';
import { paintFaults, tryClippedWash } from '../paint/sound';
import type { SproutDebug } from './debug';

/** `ok`, or what came out in the middle of a clipped wash (161 is right, 236 is no wash). */
function clipped(size: number, opts?: CanvasRenderingContext2DSettings): string {
  try {
    const read = tryClippedWash(makeCanvas(size, size).getContext('2d', opts) as Ctx2D);
    return read === null ? 'ok' : `BROKEN (${read})`;
  } catch (err) {
    return `BROKEN (${String(err)})`;
  }
}

function gpuName(): string {
  const gl = document.createElement('canvas').getContext('webgl');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

export async function paintInfo(s: SproutDebug, stage: HTMLCanvasElement, losses: number): Promise<string[]> {
  const cache = await s.paintCache.stats();
  const { lastView: v, painting } = s.sceneStats();
  const workers = s.paintWorkers();
  const faults = paintFaults();
  return [
    `clipped wash, GPU 96: ${clipped(96)}`,
    `clipped wash, GPU 1024: ${clipped(1024)}`,
    `clipped wash, memory 1024: ${clipped(1024, PAINTED_ON)}`,
    `workers: ${workers ? `on, ${workers.painted} painted, ${workers.failed} failed` : 'off'}`,
    `context losses: ${losses}`,
    `bad pictures: ${faults.length ? '' : 'none'}`,
    ...faults.map((f) => `  ${f}`),
    `painting: ${v ? `${Math.ceil(v.rect.w * v.scale)}x${Math.ceil(v.rect.h * v.scale)} at ${v.scale.toFixed(2)}` : 'none'}${painting ? ', painting' : ''}`,
    `stage: ${stage.width}x${stage.height}, dpr ${devicePixelRatio}`,
    `cache: ${cache.version}, ${cache.off ?? `${cache.entries} pictures, ${Math.round(cache.bytes / 1024)} KB`}, ${cache.errors} errors`,
    `GPU: ${gpuName()}`,
    `memory: ${(navigator as { deviceMemory?: number }).deviceMemory ?? '?'} GB, ${navigator.hardwareConcurrency} cores`,
    navigator.userAgent,
  ];
}

/** Put the readout over the garden. */
export function showPaintInfo(s: SproutDebug, stage: HTMLCanvasElement): void {
  let losses = 0;
  stage.addEventListener('contextlost', () => losses++);
  const box = document.createElement('pre');
  box.dataset.testid = 'paint-info';
  box.style.cssText = 'position:fixed;inset:auto 0 0 0;z-index:9999;margin:0;padding:10px;max-height:60vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:#fffdf6;color:#222;font:12px/1.45 ui-monospace,monospace;user-select:text';
  const read = async () => {
    box.textContent = 'reading…';
    await s.scenePainted();
    box.textContent = (await paintInfo(s, stage, losses)).join('\n');
  };
  box.addEventListener('click', () => void read());
  document.body.append(box);
  void read();
}
