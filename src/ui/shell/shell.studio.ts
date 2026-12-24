import type { StudioEntry, StudioSection } from '../../studio/types';
import { fragment, h } from '../dom';
import { createGardenName } from './garden-name';
import type { Layout, LayoutMode } from './layout';
import { createNav, GARDEN, type NavItem } from './nav';
import { createPanels, type PanelDef, type PanelHost, type PanelView } from './panels';
import shellCss from './shell.css?inline';

/**
 * The shell at real window sizes (docs/systems/ui.md › The shell): the real elements and styles,
 * drawn through an SVG `foreignObject` over a plain wash. Web fonts do not load there.
 */
const tokens = Object.values(import.meta.glob<string>('../theme/tokens.css', { query: '?inline', import: 'default', eager: true }));

const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const ICON = {
  garden: svg('M3 20h18M12 20c0-6 3-10 8-11-1 6-4 9-8 11zM12 20c0-4-2-7-7-8 0 5 3 7 7 8z'),
  progress: svg('M5 20v-7M12 20V5M19 20v-10M3 20h18'),
  calendar: svg('M4 6h16v14H4zM4 11h16M8 3v4M16 3v4'),
  sound: svg('M4 10v4h3l5 4V6l-5 4zM15.5 9.5a4 4 0 0 1 0 5M18 7a8 8 0 0 1 0 10'),
  more: svg('M4.5 12h1M11.5 12h1M18.5 12h1'),
  chevron: svg('M7 10l5 5 5-5'),
};
const NAV: NavItem[] = [
  { id: GARDEN, label: 'Garden', icon: ICON.garden, in: ['phone'] },
  { id: 'progress', label: 'Progress', icon: ICON.progress },
  { id: 'calendar', label: 'Calendar', icon: ICON.calendar },
  { id: 'sound', label: 'Sound', icon: ICON.sound, in: ['desk', 'rail'] },
  { id: 'more', label: 'More', icon: ICON.more },
];

const SAMPLE_CSS = `
.s-row{display:flex;align-items:center;gap:12px;min-height:58px;border-top:1px solid var(--line)}.s-row:first-child{border-top:0}
.s-row b{display:block;font-weight:500}.s-row small{font-size:13.5px;line-height:18px;color:var(--ink-2)}
.s-label{font-weight:600;font-size:14px;margin:12px 0 6px}
.s-field{height:44px;border-radius:11px;box-shadow:inset 0 0 0 1px var(--edge)}
.s-card{height:132px;border-radius:12px;box-shadow:inset 0 0 0 1px var(--line)}
.s-start{display:grid;grid-template-columns:290px 1fr;gap:24px}.s-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
#ui[data-layout=phone] .s-start{display:block}
.s-foot{display:flex;align-items:center;justify-content:space-between;gap:12px}
.s-go{height:44px;padding:0 22px;border:0;border-radius:11px;background:var(--leaf);color:var(--on-leaf,#fff);font:600 15px var(--font-text)}
#ui[data-tone=night] .s-go{color:var(--on-leaf,#10211a)}#ui[data-layout=phone] .s-go{width:100%;height:48px}`;

const row = (title: string, line: string): HTMLElement => h('div.s-row', {}, h('div', {}, h('b', {}, title), h('small', {}, line)));
const rows = (n: number): HTMLElement[] =>
  Array.from({ length: n }, (_, i) => row(['Biology ch. 4', 'Organic chemistry', 'Essay draft', 'Statistics'][i % 4]!, ['2 h 30 min', '1 h 50 min', '1 h', '50 min'][i % 4]!));
const foot = (words: string, act: string): HTMLElement => h('div.s-foot', {}, words ? h('span', {}, words) : null, h('button.s-go', { type: 'button' }, act));

const DEFS: PanelDef[] = [
  { id: 'progress', title: 'Progress', size: 'narrow', mount: (body) => body.append(...rows(24)) },
  { id: 'calendar', title: 'Calendar', size: 'wide', mount: (body) => body.append(...rows(6)) },
  { id: 'gardens', title: 'Gardens', size: 'narrow', side: 'garden', phone: 'full', mount: (body) => body.append(...rows(4)) },
  { id: 'more', title: 'More', size: 'narrow', mount: (body) => body.append(row('Notifications', 'On, for breaks and the end of a session'), row('Pressed flowers', '3 plants you replaced'), row('Garden data', 'Save a copy, or bring one back'), row('Tips', 'How things work here')) },
  { id: 'sessions', title: 'Sessions', size: 'narrow', side: 'timer', phone: 'sheet', mount: (body) => body.append(...rows(3)) },
  {
    id: 'start',
    title: 'New session',
    size: 'start',
    phone: 'full',
    mount(body, panel) {
      const label = (t: string) => h('div.s-label', {}, t);
      body.append(
        h('div.s-start', {}, h('div', {}, label('What are you studying?'), h('div.s-field'), label('How long?'), h('div.s-field')), h('div', {}, label('50 min or more'), h('div.s-grid', {}, ...Array.from({ length: 18 }, () => h('div.s-card'))))),
      );
      panel.setFooter(foot('Japanese Iris', 'Choose a spot'));
    },
  },
];
const planView = (): PanelView => ({
  id: 'plan',
  title: 'Plan a session',
  body: h('div', {}, h('div.s-label', {}, 'What will you study?'), h('div.s-field'), h('div.s-label', {}, 'Time'), h('div.s-field')),
  footer: foot('', 'Save plan'),
});

interface Scene {
  id: string;
  label: string;
  mode: LayoutMode;
  size: [number, number];
  night?: boolean;
  name?: string;
  show?(panels: PanelHost): void;
}

function markup(s: Scene): string {
  const root = h('div', { id: 'ui', 'data-layout': s.mode, 'data-tone': s.night ? 'night' : 'day' });
  if (s.mode === 'phone') {
    // a status bar and a home indicator, as in the design's pictures
    root.style.setProperty('--safe-t', '46px');
    root.style.setProperty('--safe-b', '22px');
  }
  const layout: Layout = { mode: () => s.mode, onChange: () => () => undefined, dispose: () => undefined };
  const panels = createPanels({ root, layout });
  for (const def of DEFS) panels.add(def);
  const nav = createNav({ items: NAV, panels, layout });
  const name = createGardenName({ name: s.name ?? 'Japanese garden', panels, panel: 'gardens', chevron: ICON.chevron });
  const end = h('div.shell-end', {}, s.mode === 'phone' ? h('button.shell-bar.shell-square', { type: 'button', 'aria-label': 'Turn sound off' }, fragment(ICON.sound)) : null);
  root.prepend(name.el, h('div.shell-top', {}, nav.el, end));
  s.show?.(panels);
  const css = [...tokens, shellCss, SAMPLE_CSS, '*{transition:none!important;animation:none!important}'].join('\n');
  const html = new XMLSerializer().serializeToString(h('div', {}, h('style', {}, css), root));
  nav.dispose();
  name.dispose();
  panels.dispose();
  return html;
}

function draw(canvas: HTMLCanvasElement, s: Scene): void {
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [at, day, night] of [[0, '#a9bcc4', '#3d4468'], [0.38, '#e3dcbc', '#5a5f80'], [0.45, '#c3c897', '#59696c'], [0.7, '#8fb09c', '#35525f'], [1, '#e6dcb8', '#454a58']] as const) g.addColorStop(at, s.night ? night : day);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const [w, hgt] = s.size;
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${markup(s)}</foreignObject></svg>`;
  const img = new Image();
  img.onload = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}`;
}

const DESK = [1440, 900] as [number, number];
const TAB = [820, 1180] as [number, number];
const PHONE = [390, 844] as [number, number];
const RAIL = [844, 390] as [number, number];
const show = (id: string) => (panels: PanelHost) => panels.open(id);
const plan = (panels: PanelHost): void => {
  panels.open('calendar');
  panels.get('calendar')!.push(planView());
};

const scenes: Scene[] = [
  { id: 'desk-bars', label: 'desk: the garden’s name and the navigation', mode: 'desk', size: DESK },
  { id: 'desk-progress', label: 'desk: a long panel under the bar, scrolling inside', mode: 'desk', size: DESK, show: show('progress') },
  { id: 'desk-progress-night', label: 'desk, night', mode: 'desk', size: DESK, night: true, show: show('progress') },
  { id: 'desk-more', label: 'desk: a short panel is as high as its content', mode: 'desk', size: DESK, show: show('more') },
  { id: 'desk-gardens', label: 'desk: a panel under the garden’s name', mode: 'desk', size: DESK, show: show('gardens') },
  { id: 'desk-sessions', label: 'desk: a panel above the timer', mode: 'desk', size: DESK, show: show('sessions') },
  { id: 'desk-start', label: 'desk: the start panel, its footer always in view', mode: 'desk', size: DESK, show: show('start') },
  { id: 'desk-view', label: 'desk: a view pushed inside the calendar, with Back', mode: 'desk', size: DESK, show: plan },
  { id: 'tab-progress', label: 'upright tablet: desk layout', mode: 'desk', size: TAB, show: show('progress') },
  { id: 'tab-start', label: 'upright tablet: the start panel', mode: 'desk', size: TAB, show: show('start') },
  { id: 'phone-bars', label: 'phone: the navigation along the bottom; a long name', mode: 'phone', size: PHONE, name: 'Takahashi Haruka’s rocky waterfall' },
  { id: 'phone-page', label: 'phone: a page above the navigation', mode: 'phone', size: PHONE, show: show('progress') },
  { id: 'phone-full', label: 'phone: over the navigation, with a footer', mode: 'phone', size: PHONE, show: show('start') },
  { id: 'phone-view', label: 'phone: a view of a page covers the navigation', mode: 'phone', size: PHONE, show: plan },
  { id: 'phone-sheet', label: 'phone: a sheet from the bottom', mode: 'phone', size: PHONE, show: show('sessions') },
  { id: 'phone-page-night', label: 'phone, night', mode: 'phone', size: PHONE, night: true, show: show('more') },
  { id: 'rail-bars', label: 'phone on its side: the rail', mode: 'rail', size: RAIL },
  { id: 'rail-progress', label: 'phone on its side: a panel beside the rail', mode: 'rail', size: RAIL, show: show('progress') },
  { id: 'rail-start', label: 'phone on its side: the start panel over everything', mode: 'rail', size: RAIL, show: show('start') },
];

const section: StudioSection = {
  id: 'ui-frame',
  title: 'UI · names, navigation and panels',
  order: 520,
  entries: scenes.map((s): StudioEntry => ({ id: s.id, label: s.label, w: s.size[0], h: s.size[1], render: (canvas) => draw(canvas, s) })),
};

export default section;
