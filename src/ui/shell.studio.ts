import { createRng } from '../core/rng';
import type { StudioSection } from '../studio/types';
import { brushStrokePath } from './brush-path';
import { drawIcon, drawSproutMark, ICON_STROKES, type IconName } from './icons';
import { deckledPath, deckledRoundPath } from './paper';

/**
 * The app shell's visual pieces (ADRs 0130–0136): ink icons and their paper chips, the sessions'
 * rows and a tip's note. DOM pieces are redrawn here with the same paths, to be seen side by side.
 */
const INK = '#3b352e';
const PAPER = '#f3ecd9';
const VERMILION = '#ad452d';

function slip(ctx: CanvasRenderingContext2D, seed: string, x: number, y: number, w: number, h: number, round = false): void {
  const p = new Path2D(round ? deckledRoundPath(createRng(seed)) : deckledPath(createRng(seed)));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 1000, h / 1000);
  ctx.fillStyle = PAPER;
  ctx.globalAlpha = 0.95;
  ctx.fill(p);
  ctx.restore();
  // the outline at a constant 1 px (as `vector-effect: non-scaling-stroke` does in the page)
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.26;
  ctx.lineWidth = 1;
  const m = new DOMMatrix().translate(x, y).scale(w / 1000, h / 1000);
  const q = new Path2D();
  q.addPath(p, m);
  ctx.stroke(q);
  ctx.restore();
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, font: string, color = INK): void {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

const section: StudioSection = {
  id: 'ui-shell',
  title: 'UI · app shell',
  order: 521,
  entries: [
    {
      id: 'icons',
      label: 'ink icons (24 px glyphs)',
      w: 560,
      h: 24 + Math.ceil(Object.keys(ICON_STROKES).length / 9) * 56,
      render(canvas, { pixelRatio }) {
        const ctx = canvas.getContext('2d')!;
        ctx.scale(pixelRatio, pixelRatio);
        const names = Object.keys(ICON_STROKES) as IconName[];
        names.forEach((n, i) => {
          const x = 12 + (i % 9) * 60;
          const y = 12 + Math.floor(i / 9) * 56;
          drawIcon(ctx, n, x, y, 24, INK);
          text(ctx, n, x - 4, y + 36, '10px "Zen Kaku Gothic New", sans-serif', '#5c5449');
        });
      },
    },
    {
      id: 'marks',
      label: 'marks, not dots (ADR 0194): the inked sprout beside what begins a planting and what grows now, at 12–22 px, on paper and on the seal; the brush mark under a chosen chip',
      w: 560,
      h: 150,
      render(canvas, { pixelRatio }) {
        const ctx = canvas.getContext('2d')!;
        ctx.scale(pixelRatio, pixelRatio);
        ctx.fillStyle = '#f3ecd9';
        ctx.fillRect(0, 0, 560, 150);
        [12, 16, 20, 22].forEach((size, i) => drawSproutMark(ctx, 14 + i * 34, 30 - size / 2, size, '#5c5449'));
        slip(ctx, 'dense-1', 160, 10, 200, 46);
        drawSproutMark(ctx, 176, 23, 20, '#5c5449');
        text(ctx, 'Start studying', 204, 34, '18px "Zen Antique", serif');
        // on the vermilion seal: drawn in the cream of the words
        ctx.fillStyle = VERMILION;
        ctx.fillRect(380, 12, 170, 42);
        drawSproutMark(ctx, 394, 23, 20, '#f7f0e1', 'rgba(247, 240, 225, 0.35)');
        text(ctx, 'Start studying', 420, 34, '17px "Zen Antique", serif', '#f7f0e1');
        // a chosen chip: paper and a brush mark under the words
        slip(ctx, 'slip-1', 14, 80, 110, 44);
        text(ctx, '50 min', 40, 101, '18px "Zen Kaku Gothic New", sans-serif');
        const mark = new Path2D(brushStrokePath('mark', { length: 56, width: 2.4, wobble: 0.4, steps: 18 }));
        ctx.save();
        ctx.translate(40, 113);
        ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = 'rgba(173, 69, 45, 0.8)';
        ctx.fill(mark);
        ctx.restore();
        text(ctx, 'growing now', 190, 101, '16px "Zen Kaku Gothic New", sans-serif', '#5c5449');
        drawSproutMark(ctx, 170, 93, 16, '#5c5449');
      },
    },
    {
      id: 'corner-chips',
      label: 'corner tools on paper chips, over a painted wash',
      w: 320,
      h: 90,
      render(canvas, { pixelRatio }) {
        const ctx = canvas.getContext('2d')!;
        ctx.scale(pixelRatio, pixelRatio);
        // a garden-ish wash behind, to judge legibility
        const g = ctx.createLinearGradient(0, 0, 320, 0);
        g.addColorStop(0, '#a9b386');
        g.addColorStop(1, '#6f7a52');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 320, 90);
        (['soundOff', 'floating', 'book', 'data', 'info'] as IconName[]).forEach((n, i) => {
          const x = 14 + i * 58;
          slip(ctx, `chip-${i % 3}`, x, 20, 48, 48, true);
          drawIcon(ctx, n, x + 12, 32, 24, INK);
        });
      },
    },
    {
      id: 'tip-note',
      label: 'a tip note with its small inked × (ADR 0211): at rest, pointed at or focused (deeper ink on a lifted dab, the ink ring), and the 32 px target it hides',
      w: 600,
      h: 128,
      render(canvas, { pixelRatio }) {
        const ctx = canvas.getContext('2d')!;
        ctx.scale(pixelRatio, pixelRatio);
        // a pale sky wash behind, as over the painting
        const g = ctx.createLinearGradient(0, 0, 0, 128);
        g.addColorStop(0, '#b9c9d3');
        g.addColorStop(1, '#dfe3d2');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 600, 128);
        const x = (cx: number, cy: number, color: string) => {
          // the `close` icon's own strokes at 14 px, as `.tip-x .ink-icon` draws them (stroke 2.5)
          ctx.save();
          ctx.translate(cx - 7, cy - 7);
          ctx.scale(14 / 24, 14 / 24);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.lineCap = 'round';
          for (const st of ICON_STROKES.close) ctx.stroke(new Path2D(st.d));
          ctx.restore();
        };
        const states = ['rest', 'hover / focus', 'target'] as const;
        states.forEach((state, i) => {
          const left = 10 + i * 196;
          const top = 26;
          ctx.save();
          ctx.translate(left, top);
          ctx.rotate((-0.6 * Math.PI) / 180);
          slip(ctx, `tip-${i}`, 0, 0, 186, 62);
          text(ctx, 'Tap the speaker for', 12, 19, '15px "Zen Kaku Gothic New", sans-serif');
          text(ctx, 'quiet garden sounds.', 12, 40, '15px "Zen Kaku Gothic New", sans-serif');
          const cx = 186 - 17;
          const cy = 3 + 16 - (state === 'hover / focus' ? 1 : 0);
          if (state === 'hover / focus') {
            // the paper dab lifts a pixel with a soft wash under it
            ctx.fillStyle = 'rgba(74, 64, 52, 0.16)';
            ctx.beginPath();
            ctx.ellipse(cx, cy + 1.5, 12, 11.5, 0, 0, Math.PI * 2);
            ctx.fill();
            const dab = ctx.createRadialGradient(cx, cy, 0, cx, cy, 12);
            dab.addColorStop(0, 'rgba(246, 240, 226, 0.82)');
            dab.addColorStop(0.62, 'rgba(246, 240, 226, 0.5)');
            dab.addColorStop(1, 'rgba(246, 240, 226, 0)');
            ctx.fillStyle = dab;
            ctx.beginPath();
            ctx.ellipse(cx, cy, 12, 11.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = INK;
            ctx.lineWidth = 1.6;
            ctx.strokeRect(cx - 13, cy - 13, 26, 26);
          }
          if (state === 'target') {
            ctx.save();
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = VERMILION;
            ctx.globalAlpha = 0.6;
            ctx.lineWidth = 1;
            ctx.strokeRect(cx - 16, cy - 16, 32, 32);
            ctx.restore();
          }
          x(cx, cy, state === 'rest' ? '#5c5449' : INK);
          ctx.restore();
          text(ctx, state, left + 4, 112, '11px "Zen Kaku Gothic New", sans-serif', '#5c5449');
        });
      },
    },
  ],
};

export default section;
