import { recommendPlans } from '../core/plans';
import { selectableSpecies } from '../core/rewards';
import { compatibleSlots } from '../core/placement';
import type { PlantInstance } from '../core/state';
import { floraOf } from '../plants/flora';
import { allSpecies, getSpecies } from '../plants/registry';
import { whenPlantViewsReady } from '../plants/view';
import { createViewport } from '../render/viewport';
import { JAPANESE_GARDEN } from '../scenery/japanese-garden';
import type { StudioEntry, StudioSection } from '../studio/types';
import type { UIContext } from './context';
import { h } from './dom';
import placementCss from './placement.css?inline';
import { createPlacement } from './placement';
import { cardPreview, createPreviewCache } from './previews';
import shellCss from './shell/shell.css?inline';
import type { Layout, LayoutMode } from './shell/layout';
import { createPanels, type PanelHost } from './shell/panels';
import startCss from './start.css?inline';
import { createStartPanel, PLANT_VIEW, type StartPanel } from './start-panel';
import baseCss from './theme/base.css?inline';
import controlsCss from './theme/controls.css?inline';
import tokensCss from './theme/tokens.css?inline';
import type { PlantingDraft } from './types';

/**
 * Starting a session and choosing a spot, at real window sizes with the Japanese garden's plants
 * (docs/systems/ui.md). The real elements, drawn through an SVG `foreignObject`; web fonts do not load there.
 */
const previews = createPreviewCache(getSpecies);
const slots = JAPANESE_GARDEN.geometry.slots;
const plants = [
  { slotId: 'shore-3', speciesId: 'camellia' },
  { slotId: 'meadow-4', speciesId: 'balloon-flower' },
] as PlantInstance[];

interface Demo {
  root: HTMLElement;
  panels: PanelHost;
  start: StartPanel;
}

/** The start panel over an empty root, with a draft of its own; also mounted by hand when measuring it in a browser. */
export function demoStart(mode: LayoutMode, night: boolean, draft: PlantingDraft, size: readonly [number, number]): Demo & { place(): void } {
  const root = h('div', { id: 'ui', 'data-layout': mode, 'data-tone': night ? 'night' : 'day' });
  const layout: Layout = { mode: () => mode, onChange: () => () => undefined, dispose: () => undefined };
  const deps = {
    root,
    controller: {
      recommendPlans,
      selectableSpecies: (minutes: number) => selectableSpecies(floraOf(allSpecies(), JAPANESE_GARDEN.flora), minutes),
      placementOptions: (id: string) => compatibleSlots(getSpecies(id)!, slots, plants),
      retireTip: () => undefined,
      updateSettings: () => undefined,
    },
    store: { get: () => ({ scenery: JAPANESE_GARDEN.id, log: ['Biology ch. 4', 'Essay draft', 'Statistics ch. 5'].map((taskName, startedAt) => ({ taskName, startedAt })), schedules: [] }) },
    getSpecies,
    slots: () => slots,
    viewport: () => createViewport(size[0], size[1], 1),
  };
  const ctx = { deps, previews, changed: () => undefined } as unknown as UIContext;
  const panels = createPanels({ root, layout });
  const placement = createPlacement(ctx, draft, { begin: () => undefined, back: () => (placement.close(), panels.open('start', { view: PLANT_VIEW })) });
  const place = (): void => {
    panels.close();
    placement.open();
  };
  const start = createStartPanel(ctx, draft, layout, { chooseSpot: place });
  panels.add(start.def);
  root.append(placement.layer, placement.bar);
  return { root, panels, start, place };
}

interface Scene {
  id: string;
  label: string;
  mode: LayoutMode;
  size: readonly [number, number];
  night?: boolean;
  draft?: Partial<PlantingDraft>;
  view?: string;
  spot?: boolean;
  /** press this plant */
  press?: string;
}

/** The scene as markup: a canvas does not survive it, so each becomes its picture. */
async function markup(s: Scene): Promise<string> {
  const draft: PlantingDraft = { taskName: 'Biology ch. 4', goalMinutes: 75, planId: 'pomodoro', speciesId: 'japanese-iris', slotId: null, ...s.draft };
  const demo = demoStart(s.mode, s.night ?? false, draft, s.size);
  const { root, panels, start } = demo;
  if (s.mode === 'phone') {
    // a status bar and a home indicator, as in the design's pictures
    root.style.setProperty('--safe-t', '46px');
    root.style.setProperty('--safe-b', '22px');
  }
  const css = [tokensCss, baseCss, controlsCss, shellCss, startCss, placementCss, '*{transition:none!important;animation:none!important;content-visibility:visible!important}'].join('\n');
  // laid out at its size with its own styles: what stands on the footer's line depends on the room
  const holder = h('div', { style: { position: 'fixed', top: '0', left: '0', width: `${s.size[0]}px`, height: `${s.size[1]}px`, transform: 'translate(0)', visibility: 'hidden' } }, h('style', {}, css), root);
  document.body.append(holder);
  try {
    if (s.spot) demo.place();
    else panels.open('start', { view: s.view });
    if (s.press) root.querySelector<HTMLElement>(`.start-plant[data-species-id="${s.press}"]`)?.click();
    await start.previewsReady();
    await Promise.all([draft.speciesId, s.press].map(async (id) => id && previews.whenReady(id, cardPreview(id))));
    // the chosen plant's larger picture is painted once it is asked for
    await whenPlantViewsReady();
    await new Promise((r) => setTimeout(r, 50));
    for (const c of [...root.querySelectorAll('canvas')]) c.replaceWith(h('img', { class: c.className, src: c.toDataURL(), alt: '', style: c.style.cssText }));
    for (const i of [...root.querySelectorAll('input')]) i.setAttribute('value', i.value);
    return new XMLSerializer().serializeToString(h('div', {}, h('style', {}, css), root));
  } finally {
    (document.activeElement as HTMLElement | null)?.blur();
    panels.dispose();
    start.dispose();
    holder.remove();
  }
}

function draw(canvas: HTMLCanvasElement, s: Scene): void {
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [at, day, night] of [[0, '#a9bcc4', '#3d4468'], [0.38, '#e3dcbc', '#5a5f80'], [0.45, '#c3c897', '#59696c'], [0.7, '#8fb09c', '#35525f'], [1, '#e6dcb8', '#454a58']] as const) g.addColorStop(at, s.night ? night : day);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const [w, hgt] = s.size;
  void markup(s).then((html) => {
    const img = new Image();
    img.onload = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

const DESK = [1440, 900] as const;
const PHONE = [390, 844] as const;
const RAIL = [844, 390] as const;
const NONE = { speciesId: null };

const scenes: Scene[] = [
  { id: 'desk', label: 'desk: a plant is chosen', mode: 'desk', size: DESK },
  { id: 'desk-night', label: 'desk, night', mode: 'desk', size: DESK, night: true },
  { id: 'desk-empty', label: 'desk: no plant yet', mode: 'desk', size: DESK, draft: { ...NONE, taskName: '' } },
  { id: 'desk-longer', label: 'desk: a plant that needs longer was pressed', mode: 'desk', size: DESK, draft: { ...NONE, goalMinutes: 25 }, press: 'camellia' },
  { id: 'small', label: 'a small laptop', mode: 'desk', size: [1280, 720] },
  { id: 'tablet', label: 'an upright tablet', mode: 'desk', size: [820, 1180] },
  { id: 'rail', label: 'phone on its side', mode: 'rail', size: RAIL },
  { id: 'phone', label: 'phone: the first page', mode: 'phone', size: PHONE },
  { id: 'phone-plant', label: 'phone: the plants', mode: 'phone', size: PHONE, view: PLANT_VIEW },
  { id: 'phone-plant-night', label: 'phone, night', mode: 'phone', size: PHONE, view: PLANT_VIEW, night: true },
  { id: 'spot-desk', label: 'desk: a spot is chosen; two are taken', mode: 'desk', size: DESK, spot: true, draft: { slotId: 'shore-5' } },
  { id: 'spot-desk-night', label: 'desk, night: a taken spot is chosen', mode: 'desk', size: DESK, spot: true, night: true, draft: { slotId: 'shore-3' } },
  { id: 'spot-rail', label: 'phone on its side', mode: 'rail', size: RAIL, spot: true },
  { id: 'spot-phone', label: 'phone: the sheet', mode: 'phone', size: PHONE, spot: true, draft: { slotId: 'shore-5' } },
];

const section: StudioSection = {
  id: 'ui-start',
  title: 'UI · starting a session',
  order: 522,
  entries: scenes.map((s): StudioEntry => ({ id: s.id, label: s.label, w: s.size[0], h: s.size[1], render: (canvas) => draw(canvas, s) })),
};

export default section;
