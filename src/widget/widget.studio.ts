import '../ui/fonts.css';
import { allSpecies } from '../plants/registry';
import { renderPlantView } from '../plants/view';
import type { StudioEntry, StudioSection } from '../studio/types';
import { buildCard, CARD_CSS, CARD_H, CARD_W, fillCard, type CardTone } from './card';
import type { WidgetPhase, WidgetStatus } from './contract';
import { drawFavicon, FAVICON_RENDER_PX, FAVICON_STEPS, type FaviconModel } from './favicon';
import { session, status, timeline } from './test-helpers';
import { widgetView, type WidgetView } from './view';

/**
 * Studio · Widget: the floating timer in every state, at its sizes, by day and by night, and the tab's
 * six icons. The card is the real one through an SVG `foreignObject`, where web fonts do not load:
 * judge shape and colour here, the type in the app.
 */

const SPECIES = 'japanese-iris';
const speciesName = (id: string) => allSpecies().find((s) => s.id === id)?.name;
const PLAN = session().plan; // 25 focus · 10 break · 25 focus
const MIN = 60_000;

/** A status `minutes` into the 60-minute plan. */
function statusAt(minutes: number, seed: number, paused = false): WidgetStatus {
  const blockIndex = minutes < 25 ? 0 : minutes < 35 ? 1 : 2;
  const phase: WidgetPhase = paused ? 'paused' : blockIndex === 1 ? 'break' : 'focus';
  return {
    phase,
    session: session({ speciesId: SPECIES, seed }),
    timeline: timeline({
      blockIndex,
      block: PLAN.blocks[blockIndex]!,
      blockRemainingMs: ([25, 35, 60][blockIndex]! - minutes) * MIN,
      totalRemainingMs: (60 - minutes) * MIN,
      growth: (Math.min(minutes, 25) + Math.max(0, minutes - 35)) / 50,
      progress: minutes / 60,
    }),
  };
}

interface Shot {
  view(seed: number): WidgetView;
  w?: number;
  h?: number;
  tone?: CardTone;
  hover?: boolean;
  watering?: number;
}

const running = (minutes: number, paused = false) => (seed: number) => widgetView(statusAt(minutes, seed, paused), { speciesName });
const done = (seed: number) => widgetView(status(), { completed: session({ speciesId: SPECIES, seed }), speciesName });
const twoWaiting = () =>
  widgetView({
    ...status(),
    sessions: [
      { session: { id: 'essay', taskName: 'Essay draft' }, active: false },
      { session: { id: 'maths', taskName: 'Maths set' }, active: false, lastLeft: true },
    ],
  });
const withOthers = (seed: number) =>
  widgetView({ ...statusAt(45, seed), sessions: [{ session: { id: 'session-test', taskName: 'Biology ch. 4' }, active: true }, { session: { id: 'essay', taskName: 'Essay' }, active: false }] });

const STATES: Shot[] = [
  { view: running(45.8) },
  { view: running(30.8) },
  { view: running(45.8, true) },
  { view: done },
  { view: () => widgetView(status()) },
  { view: twoWaiting },
];
const GAP = 20;
const held = CARD_CSS.replace(/position:\s*fixed/g, 'position: absolute').replace(/:hover/g, '.is-hover');

function sheet(id: string, label: string, columns: number, shots: Shot[]): StudioEntry {
  const cw = Math.max(...shots.map((s) => s.w ?? CARD_W)) + GAP;
  const ch = Math.max(...shots.map((s) => s.h ?? CARD_H)) + GAP;
  const w = columns * cw + GAP;
  const h = Math.ceil(shots.length / columns) * ch + GAP;
  return {
    id,
    label,
    w,
    h,
    render(canvas, { seed, pixelRatio }) {
      const ctx = canvas.getContext('2d')!;
      const page = document.createElement('div');
      const style = document.createElement('style');
      style.textContent = held;
      page.append(style);
      const placed = shots.map((s, i) => {
        const at = { x: GAP + (i % columns) * cw, y: GAP + Math.floor(i / columns) * ch, w: s.w ?? CARD_W, h: s.h ?? CARD_H };
        const card = buildCard(document);
        const view = s.view(seed);
        fillCard(card, view, null);
        card.root.classList.toggle('is-hover', s.hover === true);
        const frame = document.createElement('div');
        frame.dataset.tone = s.tone ?? 'day';
        frame.style.cssText = `position:absolute;left:${at.x}px;top:${at.y}px;width:${at.w}px;height:${at.h}px`;
        frame.append(card.root);
        page.append(frame);
        return { ...at, shot: s, view };
      });
      const html = new XMLSerializer().serializeToString(page);
      const img = new Image();
      img.onload = () => {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ccd3ce';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        ctx.scale(pixelRatio, pixelRatio);
        for (const { x, y, w: pw, h: ph, shot, view } of placed) {
          if (view.speciesId === null || shot.hover || pw < 260 || ph < 130) continue;
          const plant = document.createElement('canvas');
          const width = pw * 0.3286;
          plant.width = Math.round(width * pixelRatio);
          plant.height = Math.round(ph * pixelRatio);
          renderPlantView(plant, { speciesId: view.speciesId, seed: view.seed, growth: view.growth, watering: shot.watering ?? null });
          ctx.save();
          if (view.mode === 'paused') {
            ctx.filter = 'grayscale(1)';
            ctx.globalAlpha = 0.6;
          }
          ctx.drawImage(plant, x + pw - width, y, width, ph);
          ctx.restore();
        }
      };
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`,
      )}`;
    },
  };
}

const FAVICONS: { label: string; model: FaviconModel }[] = [
  { label: 'focus, start', model: { kind: 'focus', step: 0 } },
  { label: 'focus 40 %', model: { kind: 'focus', step: Math.round(FAVICON_STEPS * 0.4) } },
  { label: 'break', model: { kind: 'break' } },
  { label: 'paused', model: { kind: 'paused' } },
  { label: 'done', model: { kind: 'done' } },
  { label: 'due', model: { kind: 'due' } },
  { label: 'idle', model: { kind: 'idle' } },
];

/** The PNG a tab gets, scaled down as the browser does it: large, then 16 px at 1× and 2×, in colour and in grey. */
const favicons: StudioEntry = {
  id: 'favicons',
  label: 'the tab icons: large, then 16 px at 1× (enlarged) and 2×, on light and dark strips, in colour and grey',
  w: 700,
  h: 420,
  render(canvas, { pixelRatio }) {
    const ctx = canvas.getContext('2d')!;
    ctx.scale(pixelRatio, pixelRatio);
    const png = document.createElement('canvas');
    png.width = png.height = FAVICON_RENDER_PX;
    const pctx = png.getContext('2d')!;
    const small = document.createElement('canvas');
    small.width = small.height = 16;
    const sctx = small.getContext('2d')!;
    FAVICONS.forEach(({ label, model }, i) => {
      const x = 8 + i * 98;
      pctx.clearRect(0, 0, png.width, png.height);
      drawFavicon(pctx, model, FAVICON_RENDER_PX);
      ctx.fillStyle = '#4b5850';
      ctx.font = '13px sans-serif';
      ctx.fillText(label, x + 8, 18);
      [
        ['#dee1e6', 'none'],
        ['#35363a', 'none'],
        ['#dee1e6', 'grayscale(1)'],
        ['#35363a', 'grayscale(1)'],
      ].forEach(([strip, filter], row) => {
        const y = 28 + row * 96;
        ctx.fillStyle = strip!;
        ctx.fillRect(x, y, 92, 90);
        ctx.save();
        ctx.filter = filter!;
        ctx.drawImage(png, x + 6, y + 6, 40, 40);
        ctx.drawImage(png, x + 62, y + 18, 16, 16);
        sctx.clearRect(0, 0, 16, 16);
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(png, 0, 0, 16, 16);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, x + 52, y + 50, 36, 36);
        ctx.restore();
      });
    });
  },
};

const section: StudioSection = {
  id: 'widget',
  title: 'Widget · floating timer & tab icon',
  order: 510,
  entries: [
    sheet('card-states', 'focus, break, paused, done, idle, others waiting', 2, STATES),
    sheet('card-night', 'the same by night', 2, STATES.map((s) => ({ ...s, tone: 'night' }))),
    sheet('card-hover', 'a mouse over it: the task and the buttons', 2, [
      { view: running(45.8), hover: true },
      { view: withOthers, hover: true },
      { view: running(30.8), hover: true },
      { view: done, hover: true },
    ]),
    sheet('card-sizes', '240 × 100, 240 × 80, 240 × 60 and 400 × 300', 2, [
      { view: running(45.8), w: 240, h: 100 },
      { view: running(30.8), w: 400, h: 300 },
      { view: running(30.8), w: 240, h: 80 },
      { view: running(45.8, true), w: 240, h: 60 },
    ]),
    sheet('card-watering', 'the plant is watered', 1, [{ view: running(28), watering: 0.55 }]),
    favicons,
  ],
};

export default section;
