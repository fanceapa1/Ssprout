import { allSpecies } from '../plants/registry';
import type { StudioEntry, StudioSection } from '../studio/types';
import calendarCss from './calendar.css?inline';
import { createCalendarFixture, type CalendarFixture } from './calendar-fixture';
import type { CalendarView } from './calendar-model';
import { h } from './dom';
import { createPreviewCache } from './previews';
import type { Layout, LayoutMode } from './shell/layout';
import { createPanels, type PanelHost } from './shell/panels';
import shellCss from './shell/shell.css?inline';
import baseCss from './theme/base.css?inline';
import controlsCss from './theme/controls.css?inline';
import tokensCss from './theme/tokens.css?inline';

/**
 * The calendar's panel, editor and pickers at real window sizes (docs/systems/calendar.md): the real
 * elements and styles through an SVG `foreignObject`, on a made-up week. Web fonts do not load there.
 */
const CSS = [tokensCss, baseCss, controlsCss, shellCss, calendarCss, '*{transition:none!important;animation:none!important}'].join('\n');
const species = new Map(allSpecies().map((s) => [s.id, s]));
const previews = createPreviewCache((id) => species.get(id));

interface Scene {
  id: string;
  label: string;
  mode: LayoutMode;
  size: [number, number];
  night?: boolean;
  empty?: boolean;
  view?: CalendarView;
  /** what is pressed before the picture is taken */
  then?(f: CalendarFixture, panels: PanelHost, el: HTMLElement): void;
}

/** An SVG picture has no scroll and no top layer: both are put into the markup. */
function freeze(root: HTMLElement, s: Scene): void {
  const grid = root.querySelector<HTMLElement>('.cal-grid');
  if (grid) grid.style.marginTop = grid.dataset.days === '7' ? '-23.4rem' : '-44.8rem';
  for (const el of root.querySelectorAll<HTMLElement>('.is-popover')) {
    el.removeAttribute('popover');
    Object.assign(el.style, { top: '300px', left: `${s.size[0] - 436}px`, zIndex: '9' });
  }
  for (const input of root.querySelectorAll('input')) input.setAttribute('value', input.value);
  for (const c of root.querySelectorAll('canvas')) {
    const img = h('img', { class: c.className, src: c.toDataURL(), style: { width: '44px', height: '44px' } });
    c.replaceWith(img);
  }
}

function markup(s: Scene): string {
  const root = h('div', { id: 'ui', 'data-layout': s.mode, 'data-tone': s.night ? 'night' : 'day' });
  const layout: Layout = { mode: () => s.mode, onChange: () => () => undefined, dispose: () => undefined };
  const f = createCalendarFixture({ layout, previews, getSpecies: (id) => species.get(id), empty: s.empty });
  const panels = createPanels({ root, layout });
  panels.add(f.calendar.def);
  if (s.view) f.calendar.api.setView(s.view);
  panels.open('calendar');
  s.then?.(f, panels, root);
  freeze(root, s);
  const html = new XMLSerializer().serializeToString(h('div', {}, h('style', {}, CSS), root));
  panels.dispose();
  f.calendar.dispose();
  return html;
}

function draw(canvas: HTMLCanvasElement, s: Scene): void {
  const ctx = canvas.getContext('2d')!;
  const [w, hgt] = s.size;
  const paint = (): void => {
    const img = new Image();
    img.onload = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = s.night ? '#39485a' : '#b9c4a0';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${markup(s)}</foreignObject></svg>`)}`;
  };
  paint();
  // the plants' pictures come from a worker: once they are there, the list is drawn again
  if (s.mode === 'desk') return;
  const seen = ['cosmos', 'white-clover', 'japanese-iris', 'violet', 'hydrangea'];
  void Promise.all(seen.map((id) => previews.whenReady(id, { w: 44, h: 44, dpr: devicePixelRatio, seed: 0 }))).then(() => setTimeout(paint, 400));
}

const DESK = [1440, 900] as [number, number];
const TAB = [820, 1180] as [number, number];
const PHONE = [390, 844] as [number, number];
const RAIL = [844, 390] as [number, number];

const press = (sel: string) => (_f: CalendarFixture, _p: PanelHost, el: HTMLElement) => el.querySelector<HTMLElement>(sel)!.click();
const plan = press('.cal-add');
const edit = (_f: CalendarFixture, _p: PanelHost, el: HTMLElement): void => {
  el.querySelector<HTMLElement>('button.cal-block[data-status="upcoming"][data-id*="2026-12-25"], button.cal-row')!.click();
};
const editThen = (sel: string) => (f: CalendarFixture, p: PanelHost, el: HTMLElement) => {
  edit(f, p, el);
  el.querySelector<HTMLElement>(sel)!.click();
};

const scenes: Scene[] = [
  { id: 'desk-week', label: 'desk: the week, as it opens; grown, growing now, planned, passed, ended early', mode: 'desk', size: DESK },
  { id: 'desk-week-night', label: 'desk, night', mode: 'desk', size: DESK, night: true },
  { id: 'desk-day', label: 'desk: a day', mode: 'desk', size: DESK, view: 'day' },
  { id: 'desk-month', label: 'desk: the month: a dot per plant, a number past three, a ring for a plan', mode: 'desk', size: DESK, view: 'month' },
  { id: 'desk-plan', label: 'desk: Plan a session', mode: 'desk', size: DESK, then: plan },
  { id: 'desk-edit', label: 'desk: a repeating plan, about to be removed', mode: 'desk', size: DESK, then: editThen('[data-act="remove"]') },
  { id: 'tab-week', label: 'upright tablet: the week', mode: 'desk', size: TAB },
  { id: 'phone-day', label: 'phone: the day as a list, its week above it', mode: 'phone', size: PHONE },
  { id: 'phone-day-night', label: 'phone, night', mode: 'phone', size: PHONE, night: true },
  { id: 'phone-empty', label: 'phone: an empty day', mode: 'phone', size: PHONE, empty: true },
  { id: 'phone-week', label: 'phone: the week, a heading for each day', mode: 'phone', size: PHONE, view: 'week' },
  { id: 'phone-month', label: 'phone: the month', mode: 'phone', size: PHONE, view: 'month' },
  { id: 'phone-plan', label: 'phone: Plan a session', mode: 'phone', size: PHONE, then: plan },
  { id: 'phone-pick-day', label: 'phone: choosing the day is a view of its own', mode: 'phone', size: PHONE, then: (f, p, el) => (plan(f, p, el), press('#sched-date')(f, p, el)) },
  { id: 'phone-pick-time', label: 'phone: choosing the time', mode: 'phone', size: PHONE, then: (f, p, el) => (plan(f, p, el), press('#sched-time')(f, p, el)) },
  { id: 'rail-day', label: 'phone on its side: the day', mode: 'rail', size: RAIL },
];

const section: StudioSection = {
  id: 'calendar',
  title: 'UI · calendar & planning',
  order: 523,
  entries: scenes.map((s): StudioEntry => ({ id: s.id, label: s.label, w: s.size[0], h: s.size[1], render: (canvas) => draw(canvas, s) })),
};

export default section;
