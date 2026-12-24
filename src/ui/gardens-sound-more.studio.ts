import { createDefaultState, createStore, reducer, type GardenState, type Settings } from '../core/state';
import type { Opening } from '../scenery/opening';
import type { StudioEntry, StudioSection } from '../studio/types';
import type { Tone } from './ambient-light';
import type { UIContext } from './context';
import { h } from './dom';
import { createGardenDataView } from './garden-data';
import { createGardensSection, gardensPanel } from './gardens-section';
import gardensCss from './gardens.css?inline';
import { createTipsView } from './hints';
import { createMore } from './more';
import moreCss from './more.css?inline';
import type { LayoutMode } from './shell/layout';
import { createPanels, type PanelHost } from './shell/panels';
import shellCss from './shell/shell.css?inline';
import { createSoundView, soundPanel } from './sound-mixer';
import soundCss from './sound-mixer.css?inline';
import baseCss from './theme/base.css?inline';
import controlsCss from './theme/controls.css?inline';
import tokensCss from './theme/tokens.css?inline';

/**
 * Gardens, Sound and More (docs/systems/ui.md): the real panels over a flat wash, through an SVG
 * `foreignObject`. Web fonts and the gardens' pictures do not load there: the cards show their waiting wash.
 */
const CSS = [tokensCss, baseCss, controlsCss, shellCss, gardensCss, soundCss, moreCss, '*{transition:none!important;animation:none!important}'].join('\n');
const SIZE: Record<LayoutMode, [number, number]> = { desk: [1024, 860], phone: [390, 844], rail: [844, 390] };
const GARDENS = [
  ['japanese-garden', 'Japanese garden'],
  ['waterfall', 'Rocky waterfall'],
  ['oasis', 'Ksar oasis'],
  ['coast', 'Greek coast'],
] as const;

interface Scene {
  id: string;
  label: string;
  mode: LayoutMode;
  tone?: Tone;
  settings?: Partial<Settings>;
  permission?: NotificationPermission;
  opening?: Opening;
  show(panels: PanelHost): void;
}

function sampleState(settings: Partial<Settings>): GardenState {
  const base = createDefaultState(0);
  const plants = (sceneryId: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${sceneryId}-${i}`, sceneryId }));
  const log = [
    ['japanese-garden', 1300],
    ['waterfall', 495],
  ].map(([sceneryId, focusedMinutes]) => ({ sceneryId, focusedMinutes }));
  return {
    ...base,
    plants: [...plants('japanese-garden', 16), ...plants('waterfall', 9)],
    pressed: [{}, {}, {}],
    log,
    tips: { task: 'seen', duration: 'seen', plan: 'seen' },
    settings: { ...base.settings, ...settings },
  } as unknown as GardenState;
}

function markup(s: Scene): string {
  const store = createStore(sampleState(s.settings ?? {}), reducer);
  const ctx = {
    deps: {
      store,
      controller: { updateSettings: (patch: Partial<Settings>) => void store.dispatch({ type: 'settings/update', patch }) },
      sceneries: GARDENS.map(([id, name]) => ({ id, name, blurb: '' })),
      widget: s.mode === 'desk' ? { supported: true, isOpen: () => false } : undefined,
      notifications: { supported: true, permission: () => s.permission ?? 'granted' },
    },
  } as unknown as UIContext;
  const root = h('div', { id: 'ui', 'data-layout': s.mode, 'data-tone': s.tone ?? 'day' });
  const panels = createPanels({ root, layout: { mode: () => s.mode, onChange: () => () => undefined, dispose: () => undefined } });
  const gardens = createGardensSection(ctx, ctx.deps.sceneries!);
  if (s.opening) gardens.setOpening(s.opening, true);
  const sound = createSoundView(ctx);
  const pressed = () => ({ id: 'pressed', title: 'Pressed flowers', body: h('div') });
  const more = createMore(ctx, { gardens, sound, data: createGardenDataView(ctx), tips: createTipsView(ctx), pressed });
  for (const def of [gardensPanel(gardens), soundPanel(sound), more.panel]) panels.add(def);
  s.show(panels);
  // a slider's value is a property, and the picture is made of attributes
  for (const input of root.querySelectorAll('input[type="range"]')) input.setAttribute('value', (input as HTMLInputElement).value);
  const html = new XMLSerializer().serializeToString(h('div', {}, h('style', {}, CSS), root));
  panels.dispose();
  more.dispose();
  gardens.dispose();
  sound.dispose();
  return html;
}

function draw(canvas: HTMLCanvasElement, s: Scene): void {
  const g = canvas.getContext('2d')!;
  g.fillStyle = s.tone === 'night' ? '#35525f' : '#c3c897';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const [w, hgt] = SIZE[s.mode];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${markup(s)}</foreignObject></svg>`;
  const img = new Image();
  img.onload = () => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const open = (id: string, view?: string) => (panels: PanelHost) => panels.open(id, { view });
const on: Partial<Settings> = { notifications: 'granted' };

const scenes: Scene[] = [
  { id: 'desk-gardens', label: 'desk: Gardens, one opening', mode: 'desk', opening: { id: 'oasis', phase: 'opening' }, show: open('gardens') },
  { id: 'desk-gardens-night', label: 'desk, night: Gardens, one that could not be opened', mode: 'desk', tone: 'night', opening: { id: 'coast', phase: 'offline' }, show: open('gardens') },
  { id: 'desk-sound', label: 'desk: Sound, off, following the garden', mode: 'desk', show: open('sound') },
  { id: 'desk-sound-night', label: 'desk, night: Sound, on, the same everywhere', mode: 'desk', tone: 'night', settings: { muted: false, soundscape: undefined }, show: (p) => (p.open('sound'), p.get('sound')!.el.querySelector<HTMLElement>('[data-collection="standard"]')!.click()) },
  { id: 'desk-more', label: 'desk: More', mode: 'desk', settings: on, show: open('more') },
  { id: 'desk-more-night', label: 'desk, night: More', mode: 'desk', tone: 'night', settings: on, show: open('more') },
  { id: 'desk-notifications', label: 'desk: Notifications, on', mode: 'desk', settings: on, show: open('more', 'notifications') },
  { id: 'desk-data', label: 'desk: Garden data', mode: 'desk', show: open('more', 'data') },
  { id: 'phone-gardens', label: 'phone: Gardens', mode: 'phone', show: open('gardens') },
  { id: 'phone-more', label: 'phone: More, with Gardens and Sound', mode: 'phone', settings: on, show: open('more') },
  { id: 'phone-sound', label: 'phone: More › Sound', mode: 'phone', show: open('more', 'sound') },
  { id: 'phone-notifications', label: 'phone, night: Notifications, blocked', mode: 'phone', tone: 'night', permission: 'denied', show: open('more', 'notifications') },
  { id: 'phone-tips', label: 'phone: Tips, three learned', mode: 'phone', show: open('more', 'tips') },
  { id: 'rail-sound', label: 'phone on its side: Sound', mode: 'rail', show: open('sound') },
  { id: 'rail-gardens', label: 'phone on its side: Gardens', mode: 'rail', show: open('gardens') },
];

const section: StudioSection = {
  id: 'ui-more',
  title: 'UI · Gardens, Sound and More',
  order: 523,
  entries: scenes.map((s): StudioEntry => ({ id: s.id, label: s.label, w: SIZE[s.mode][0], h: SIZE[s.mode][1], render: (canvas) => draw(canvas, s) })),
};

export default section;
