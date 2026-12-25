/** Studio entry: marks kept inside a shape by a clip on an OffscreenCanvas, and by a smooth cut (ADR 0435). */
import type { StudioSection } from '../studio/types';
import { cutTo, holdTo } from './cut';
import { PAINTED_ON, PIGMENTS, blob, context2d, createPainter, drain, makeCanvas, type Pt } from './index';
import { createRng } from '../core/rng';

const [W, H, ZOOM] = [150, 60, 5];
const shape = (cx: number): Pt[] => blob(cx, H / 2, 20, 22, createRng('cut'), { irregularity: 0.2, points: 20 });
const box = (cx: number): Pt[] => [{ x: cx - 25, y: 0 }, { x: cx + 25, y: 0 }, { x: cx + 25, y: H }, { x: cx - 25, y: H }];

const section: StudioSection = {
  id: 'smooth-cuts',
  title: 'Paint engine — smooth cuts',
  order: 25,
  entries: [
    {
      id: 'edges',
      label: 'the same three washes under a clip · held to the shape (holdTo) · one layer cut to it (cutTo), 5×',
      w: W * ZOOM,
      h: H * ZOOM,
      render(canvas, { seed }) {
        const small = makeCanvas(W, H);
        const ctx = context2d(small, PAINTED_ON);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, W, H);
        const p = createPainter(small, { seed });
        const washes = (cx: number) => {
          for (const pigment of [PIGMENTS.stone, PIGMENTS.sage, PIGMENTS.stone]) p.wash(box(cx), pigment, { rng: createRng(seed), opacity: 0.5, layers: 5, deform: 0.02, edge: 0 });
        };
        ctx.save();
        ctx.beginPath();
        shape(25).forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.clip();
        washes(25);
        ctx.restore();
        const lay = holdTo(ctx, [shape(75)]);
        washes(75);
        lay();
        const L = p.layer({ x: 100, y: 0, w: 50, h: H });
        for (let k = 0; k < 6; k++) L.fill(box(125), k % 2 ? PIGMENTS.sage : PIGMENTS.stone, 0.3);
        cutTo(L, shape(125));
        drain(L.dryParts({ edge: 0 }));
        const out = canvas.getContext('2d')!;
        out.imageSmoothingEnabled = false;
        out.drawImage(small as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      },
    },
  ],
};

export default section;
