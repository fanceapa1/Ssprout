import { createDefaultState, createStore, reducer, type GardenState } from '../core/state';
import { MIN, makePlant, makePressed, makeSession, T0 } from '../core/testing';
import { allSpecies, getSpecies } from '../plants/registry';
import type { StudioEntry, StudioSection } from '../studio/types';
import type { UIContext } from './context';
import { fragment, h } from './dom';
import { ICONS } from './icons';
import { createPlantCard, type CardPlacement } from './plant-card';
import type { LayoutMode } from './shell/layout';
import shellCss from './shell/shell.css?inline';
import cardCss from './plant-card.css?inline';
import tipsCss from './tips.css?inline';

/**
 * What stands on the garden (docs/systems/camera.md, docs/systems/ui.md): the zoom, the plant card with
 * every species' words (the seed picks one), a plant's name, a message and a tip. The real elements
 * and styles, drawn through an SVG `foreignObject` over a plain wash. Web fonts do not load there.
 */
const theme = Object.values(import.meta.glob<string>(['./theme/tokens.css', './theme/base.css', './theme/controls.css'], { query: '?inline', import: 'default', eager: true }));
const CSS = [...theme, shellCss, cardCss, tipsCss, '.stage-ui{position:absolute;inset:0}*{transition:none!important;animation:none!important}'].join('\n');

interface Scene {
  id: string;
  label: string;
  mode: LayoutMode;
  size: [number, number];
  night?: boolean;
  parts(seed: number): HTMLElement[];
}

function plantCard(where: CardPlacement, make: (speciesId: string) => Partial<GardenState>, fixed?: string) {
  return (seed: number): HTMLElement[] => {
    const all = allSpecies();
    const speciesId = fixed ?? all[seed % all.length]!.id;
    const store = createStore({ ...createDefaultState(T0), ...make(speciesId) }, reducer);
    const ctx = {
      deps: { store, getSpecies, clock: { now: () => T0 + 20 * MIN }, controller: { onTick: () => () => {} }, root: h('div') },
      guest: null,
      changed() {},
      announce() {},
    } as unknown as UIContext;
    const card = createPlantCard(ctx);
    card.open('p1', where);
    const el = card.el;
    card.dispose();
    return [el];
  };
}
const grown = (speciesId: string): Partial<GardenState> => ({ plants: [makePlant({ id: 'p1', speciesId, taskName: 'Biology ch. 4', sessionMinutes: 75 })] });
const replacing = (speciesId: string): Partial<GardenState> => ({
  plants: [makePlant({ id: 'p1', speciesId, taskName: 'Organic chemistry, the whole of chapter 11', completedAt: T0 })],
  pressed: [makePressed({ speciesId: 'camellia', taskName: 'Kanji', removedAt: T0 })],
});
const growing = (speciesId: string): Partial<GardenState> => ({ session: makeSession({ id: 'p1', speciesId, taskName: 'Biology ch. 4' }) });

const zoom = (canZoomOut: boolean): HTMLElement =>
  h(
    'div.ui.zoom',
    {},
    canZoomOut ? h('button.btn.bar.zoom-all', { type: 'button' }, fragment(ICONS.wholeGarden), h('span', {}, 'Whole garden')) : null,
    h('div.bar.zoom-steps', {}, h('button.btn.btn-bare.btn-icon', { type: 'button', disabled: !canZoomOut }, fragment(ICONS.zoomOut)), h('button.btn.btn-bare.btn-icon', { type: 'button' }, fragment(ICONS.zoomIn))),
  );
const at = (el: HTMLElement, x: number, y: number): HTMLElement => (Object.assign(el.style, { translate: `${x}px ${y}px` }), el);
function tip(side: string, copy: string, x: number, y: number, px: string, py: string): HTMLElement {
  const el = at(h('p.tip.is-in', { 'data-side': side }, h('span.tip-copy', {}, copy), h('button.btn.btn-bare.btn-icon.tip-x', { type: 'button' }, fragment(ICONS.close))), x, y);
  el.style.setProperty('--point-x', px);
  el.style.setProperty('--point-y', py);
  return el;
}
const words = (): HTMLElement[] => [
  at(h('p.ui.quiet-line.is-in', {}, 'A second koi joins the first.'), 24, 16),
  at(h('p.ui.plant-label.is-in', {}, 'Kanji · 25 min · 21 October 2026'), 24, 76),
  h('div.ui.tips', {}, tip('above', 'Keep the timer on top of your other windows.', 24, 128, '40px', '100%'), tip('left', 'Quiet garden sounds. They start off.', 24, 226, '100%', '50%')),
];

const DESK = [760, 620] as [number, number];
const PHONE = [390, 844] as [number, number];
const scenes: Scene[] = [
  { id: 'zoom', label: 'zoomed in: the whole garden, − and +', mode: 'desk', size: [420, 120], parts: () => [zoom(true)] },
  { id: 'zoom-out', label: 'at the whole garden: − rests', mode: 'desk', size: [420, 120], parts: () => [zoom(false)] },
  { id: 'zoom-phone', label: 'on touch layouts only "Whole garden"', mode: 'phone', size: [390, 160], parts: () => [zoom(true)] },
  { id: 'words', label: 'a message, a plant’s name, two tips', mode: 'desk', size: [420, 310], parts: words },
  { id: 'words-night', label: 'the same by night', mode: 'desk', size: [420, 310], night: true, parts: words },
  { id: 'card', label: 'a plant’s card (species by seed: every note)', mode: 'desk', size: DESK, parts: plantCard('right', grown) },
  { id: 'card-night', label: 'by night, above the timer', mode: 'desk', size: DESK, night: true, parts: plantCard('left', grown) },
  { id: 'card-growing', label: 'the growing plant: how far, how long to go', mode: 'desk', size: DESK, parts: plantCard('right', growing) },
  { id: 'card-phone', label: 'phone: a sheet from the bottom', mode: 'phone', size: PHONE, parts: plantCard('docked', grown) },
  { id: 'card-phone-long', label: 'phone: the longest card scrolls inside', mode: 'phone', size: [360, 640], parts: plantCard('docked', replacing, 'lotus') },
  { id: 'card-rail', label: 'a phone on its side', mode: 'rail', size: [844, 390], parts: plantCard('right', grown) },
];

function draw(canvas: HTMLCanvasElement, s: Scene, seed: number): void {
  const ctx = canvas.getContext('2d')!;
  const wash = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [stop, day, night] of [[0, '#a9bcc4', '#3d4468'], [0.45, '#c3c897', '#59696c'], [1, '#8fb09c', '#35525f']] as const) wash.addColorStop(stop, s.night ? night : day);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const root = h('div.ui-root', { id: 'ui', 'data-layout': s.mode, 'data-tone': s.night ? 'night' : 'day' }, h('div.stage-ui', {}, ...s.parts(seed)));
  const html = new XMLSerializer().serializeToString(h('div', {}, h('style', {}, CSS), root));
  const img = new Image();
  img.onload = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s.size[0]}" height="${s.size[1]}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const section: StudioSection = {
  id: 'ui-camera',
  title: 'UI · zoom, plant card, messages and tips',
  order: 522,
  entries: scenes.map((s): StudioEntry => ({ id: s.id, label: s.label, w: s.size[0], h: s.size[1], render: (canvas, { seed }) => draw(canvas, s, seed) })),
};

export default section;
