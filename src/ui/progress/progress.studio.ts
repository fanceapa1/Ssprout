import { createRng } from '../../core/rng';
import { createDefaultState, type GardenState, type PlantInstance, type SessionLogEntry } from '../../core/state';
import { buildHistory } from '../../dev/fill-history';
import { allSpecies } from '../../plants/registry';
import type { StudioEntry, StudioSection } from '../../studio/types';
import { h } from '../dom';
import { createPreviewCache } from '../previews';
import type { LayoutMode } from '../shell/layout';
import { createPanels, type PanelHost } from '../shell/panels';
import shellCss from '../shell/shell.css?inline';
import baseCss from '../theme/base.css?inline';
import controlsCss from '../theme/controls.css?inline';
import tokensCss from '../theme/tokens.css?inline';
import progressCss from './progress.css?inline';
import { progressPanel, type ProgressContext } from './index';
import { local, NOW, pressedFlower, studied, WEEK } from './testing';

/**
 * The Progress panel at real window sizes (docs/systems/progress.md), through an SVG `foreignObject`:
 * the pictures paint first, then stand in it as images. Web fonts do not load there.
 */
const CSS = [tokensCss, baseCss, controlsCss, shellCss, progressCss, '*{transition:none!important}'].join('\n');
const getSpecies = (id: string) => allSpecies().find((s) => s.id === id);
const previews = createPreviewCache(getSpecies);

const plantOf = (e: SessionLogEntry): PlantInstance => ({ id: e.id, speciesId: e.speciesId, sceneryId: e.sceneryId, slotId: e.slotId, seed: e.seed, plantedAt: e.startedAt, sessionMinutes: e.goalMinutes, taskName: e.taskName, completedAt: e.endedAt });
const garden = (log: SessionLogEntry[], over: Partial<GardenState> = {}): GardenState => ({ ...createDefaultState(0), log, plants: log.filter((e) => e.outcome === 'completed').slice(-42).map(plantOf), ...over });
const flora = ['violet', 'japanese-iris', 'azalea', 'camellia', 'hydrangea', 'cosmos', 'balloon-flower', 'wild-strawberry'].flatMap((id) => getSpecies(id) ?? []);
const year = (): SessionLogEntry[] => buildHistory(createRng(12), flora, { now: NOW, days: 430 });
const BOOK = [pressedFlower(), pressedFlower({ id: 'p2', speciesId: 'violet', taskName: 'French verbs', plantedAt: local(2026, 11, 2), removedAt: local(2026, 11, 20) }), pressedFlower({ id: 'p3', speciesId: 'japanese-iris', sceneryId: 'waterfall', taskName: 'Essay draft', plantedAt: local(2026, 11, 28), removedAt: local(2026, 12, 20) })];
const LONG = [...WEEK, ...Array.from({ length: 6 }, (_, i) => studied(local(2026, 12, 22, 12 + i), 25, ['Reading the whole of the second chapter', 'Kanji', 'French verbs'][i % 3], { speciesId: 'violet', outcome: i === 5 ? 'cancelled' : 'completed' }))];

interface Scene {
  id: string;
  label: string;
  mode: LayoutMode;
  night?: boolean;
  state: () => GardenState;
  act?(root: HTMLElement, panels: PanelHost): void;
}

const press = (sel: string) => (root: HTMLElement): void => root.querySelector<HTMLElement>(sel)?.click();
const SCENES: Scene[] = [
  { id: 'desk', label: 'desk: the week, its plants under the days', mode: 'desk', state: () => garden(WEEK, { pressed: BOOK }) },
  { id: 'desk-night', label: 'desk, night', mode: 'desk', night: true, state: () => garden(WEEK, { pressed: BOOK }) },
  { id: 'desk-day', label: 'desk: a busy day pressed, its sessions listed', mode: 'desk', state: () => garden(LONG), act: press('[data-bar="2026-12-22"]') },
  { id: 'desk-month', label: 'desk: a month, by its weeks', mode: 'desk', state: () => garden(year()), act: press('[data-range="month"]') },
  { id: 'desk-all', label: 'desk: all time, by the month', mode: 'desk', state: () => garden(year(), { pressed: BOOK }), act: press('[data-range="all"]') },
  { id: 'desk-nothing', label: 'desk: a week without a session', mode: 'desk', state: () => garden([studied(local(2026, 12, 3), 50)]) },
  { id: 'desk-empty', label: 'desk: before the first session', mode: 'desk', state: () => garden([]) },
  { id: 'desk-pressed', label: 'desk: the pressed flowers', mode: 'desk', state: () => garden(WEEK, { pressed: BOOK }), act: press('[data-act="pressed"]') },
  { id: 'phone', label: 'phone: a page', mode: 'phone', state: () => garden(WEEK, { pressed: BOOK }) },
  { id: 'phone-all-night', label: 'phone, night: all time', mode: 'phone', night: true, state: () => garden(year(), { pressed: BOOK }), act: press('[data-range="all"]') },
  { id: 'phone-pressed', label: 'phone: the pressed flowers', mode: 'phone', state: () => garden(WEEK, { pressed: BOOK }), act: press('[data-act="pressed"]') },
  { id: 'rail', label: 'phone on its side', mode: 'rail', state: () => garden(WEEK) },
];
const SIZES: Record<LayoutMode, [number, number]> = { desk: [460, 880], phone: [390, 844], rail: [560, 390] };

async function markup(s: Scene): Promise<string> {
  const state = s.state();
  const root = h('div.ui', { id: 'ui', 'data-layout': s.mode, 'data-tone': s.night ? 'night' : 'day' });
  const ctx = {
    deps: {
      store: { get: () => state, subscribe: () => () => undefined },
      clock: { now: () => NOW },
      getSpecies,
      sceneries: [
        { id: 'japanese-garden', name: 'Japanese garden' },
        { id: 'waterfall', name: 'Rocky waterfall' },
      ],
      controller: { retireTip: () => false },
    },
    previews,
  } as unknown as ProgressContext;
  const panels = createPanels({ root, layout: { mode: () => s.mode, onChange: () => () => undefined, dispose: () => undefined } });
  panels.add(progressPanel(ctx, { eager: true, weekStartsOn: 1 }));
  panels.open('progress');
  s.act?.(root, panels);
  for (let i = 0; i < 300 && root.querySelector('[data-picture="waiting"]'); i++) await new Promise((r) => setTimeout(r, 100));
  for (const c of root.querySelectorAll('canvas')) c.replaceWith(h('img', { src: c.toDataURL(), style: { display: 'block', width: '100%', height: '100%' } }));
  const html = new XMLSerializer().serializeToString(h('div', {}, h('style', {}, CSS), root));
  panels.dispose();
  return html;
}

async function draw(canvas: HTMLCanvasElement, s: Scene): Promise<void> {
  const [w, hgt] = SIZES[s.mode];
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${await markup(s)}</foreignObject></svg>`)}`;
  await img.decode();
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = s.night ? '#35525f' : '#c3c897';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
}

const section: StudioSection = {
  id: 'ui-progress',
  title: 'UI · progress',
  order: 523,
  entries: SCENES.map((s): StudioEntry => ({ id: s.id, label: s.label, w: SIZES[s.mode][0], h: SIZES[s.mode][1], render: (canvas) => void draw(canvas, s) })),
};

export default section;
