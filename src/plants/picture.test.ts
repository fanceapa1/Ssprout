import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { showPicture } from './picture';
import { FakeCanvas } from './test-canvas';

/** a canvas of the page, which the browser may clear and give back */
class PageCanvas extends FakeCanvas {
  private readonly back: Array<() => void> = [];
  override addEventListener(type: string, fn: () => void): void {
    if (type === 'contextrestored') this.back.push(fn);
  }
  comeBack(): void {
    for (const fn of this.back) fn();
  }
  drawn = () => this.ctx.calls.filter((c) => c.name === 'drawImage').map((c) => c.args[0]);
}
const html = (c: FakeCanvas) => c as unknown as HTMLCanvasElement;

beforeEach(() => vi.stubGlobal('OffscreenCanvas', FakeCanvas));
afterEach(() => vi.unstubAllGlobals());

it('a picture is shown from a bitmap, never from a canvas the browser may clear, and shown again when its canvas comes back', () => {
  const [target, first, second] = [new PageCanvas(), new FakeCanvas(20, 10), new FakeCanvas(30, 10)];
  showPicture(html(target), html(first));
  expect([target.width, target.height]).toEqual([20, 10]);
  expect(showPicture(html(target), html(second))).toBe(true);
  target.comeBack();
  const drawn = target.drawn();
  expect(drawn).toHaveLength(3);
  for (const image of drawn) expect(image).not.toBeInstanceOf(FakeCanvas);
  expect(drawn.map((i) => (i as { width: number }).width)).toEqual([20, 30, 30]);
});
