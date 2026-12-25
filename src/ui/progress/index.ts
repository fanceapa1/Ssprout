import type { PlantInstance, SessionLogEntry } from '../../core/state';
import type { UIContext } from '../context';
import { clear, fragment, h, setText } from '../dom';
import { LINE_ICONS } from '../icons';
import { localeWeekStart } from '../calendar-model';
import { durationText } from '../session/timer-view';
import type { PanelDef } from '../shell/panels';
import { barTime, dayTitle, periodLine, plantLines, progressModel, step, type ProgressBar, type ProgressModel, type ProgressRange } from './model';
import { createPictures } from './pictures';
import { pressedView } from './pressed';

/** The Progress panel: what studying added up to (docs/systems/progress.md). */

export interface ProgressOptions {
  /** a plant in the grid was pressed: show it in its garden, with its card */
  openPlant?(plant: PlantInstance): void;
  weekStartsOn?: number;
  /** paint every picture at once, not as it nears the window (the studio) */
  eager?: boolean;
}

export type ProgressContext = Pick<UIContext, 'previews'> & { deps: Pick<UIContext['deps'], 'store' | 'clock' | 'getSpecies' | 'sceneries' | 'controller'> };

const RANGES: ReadonlyArray<[ProgressRange, string]> = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['all', 'All time'],
];
/** plants under a day before the rest become a number */
const DAY_PLANTS = 4;
const TASKS = 6;
/** one size for every picture, so a plant is painted once */
const PICTURE = { w: 60, h: 60 };
/** about a row of them */
const WARM_PICTURES = 14;
/** Paints the newest plants' pictures ahead, in a worker, so Progress and the calendar open with them. */
export function prewarmPictures(ctx: Pick<UIContext, 'deps' | 'previews'>): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const newest = [...ctx.deps.store.get().plants].sort((a, b) => b.completedAt - a.completedAt).slice(0, WARM_PICTURES);
  for (const p of newest) void ctx.previews.prewarm(p.speciesId, { ...PICTURE, dpr, seed: p.seed });
}

const clockTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function progressPanel(ctx: ProgressContext, opts: ProgressOptions = {}): PanelDef {
  const { store, clock, getSpecies } = ctx.deps;
  const weekStartsOn = opts.weekStartsOn ?? localeWeekStart(typeof navigator === 'undefined' ? undefined : navigator.language);
  let onOpen: ((view?: string) => void) | null = null;
  let onClose: (() => void) | null = null;

  return {
    id: 'progress',
    title: 'Progress',
    size: 'wide',
    onOpen: (view) => onOpen?.(view),
    onClose: () => onClose?.(),
    mount(body, panel) {
      const pictures = createPictures(ctx.previews, opts);
      let range: ProgressRange = 'week';
      /** null: the present week or month, whenever it is looked at */
      let at: number | null = null;
      let day: string | null = null;
      let allTasks = false;
      let seen: unknown[] = [];

      const nameOf = (speciesId: string): string => getSpecies(speciesId)?.name ?? 'A plant';
      const picture = (p: { speciesId: string; seed: number }): HTMLElement => h('span.picture', {}, pictures.add(p.speciesId, { ...PICTURE, seed: p.seed }));

      const segments = RANGES.map(([id, label]) => h('button', { type: 'button', 'data-range': id, 'data-key': `range-${id}`, onclick: () => choose(id) }, label));
      const total = h('p.t-total.progress-total');
      const period = h('p.t-small.progress-period');
      const arrow = (dir: -1 | 1): HTMLButtonElement =>
        h(
          'button.btn.btn-icon.btn-bare',
          {
            type: 'button',
            'data-act': dir < 0 ? 'earlier' : 'later',
            onclick: (e: Event) => {
              if ((e.currentTarget as HTMLElement).getAttribute('aria-disabled') === 'true') return;
              choose(range, step(range, at ?? clock.now(), dir));
            },
          },
          fragment(LINE_ICONS[dir < 0 ? 'back' : 'forward']),
        );
      const arrows = [arrow(-1), arrow(1)] as const;
      const steps = h('div.progress-steps', {}, ...arrows);
      const rest = h('div.progress-rest');
      const history = h(
        'div',
        {},
        h('div.seg', { role: 'group', 'aria-label': 'Show' }, ...segments),
        h('div.progress-head', {}, h('div', { 'aria-live': 'polite', 'aria-atomic': 'true' }, total, period), steps),
      );
      const empty = h('p.progress-empty', {}, 'Your finished sessions will add up here.');
      const page = h('div.ui.progress', {}, empty, history, rest);
      body.append(page);

      function choose(next: ProgressRange, to: number | null = null): void {
        range = next;
        // the present one goes on following the clock
        at = to !== null && progressModel([], { range, at: to, now: clock.now(), weekStartsOn }).later ? to : null;
        day = null;
        allTasks = false;
        render();
      }

      // ── the chart ────────────────────────────────────────────────────────────────────────
      function press(bar: ProgressBar): void {
        if (range === 'week') {
          day = day === bar.key ? null : bar.key;
          return render();
        }
        const into = range === 'month' ? 'week' : 'month';
        choose(into, bar.from);
        segments.find((s) => s.dataset.range === into)?.focus({ preventScroll: true });
      }

      function plantsUnder(bar: ProgressBar): HTMLElement {
        if (range !== 'week') return h('span.progress-count', {}, ...(bar.plants ? [fragment(LINE_ICONS.sprout), String(bar.plants)] : []));
        const grown = bar.entries.filter((e) => e.outcome === 'completed');
        const shown = grown.length > DAY_PLANTS ? grown.slice(0, DAY_PLANTS - 1) : grown;
        return h('span.progress-day-plants', {}, ...shown.map(picture), grown.length > shown.length ? h('span.progress-count', {}, `+${grown.length - shown.length}`) : null);
      }

      function column(bar: ProgressBar, max: number): HTMLElement {
        const inside = [
          h('span.progress-time', {}, bar.minutes > 0 ? barTime(bar.minutes) : ''),
          h('span.progress-plot', {}, bar.minutes > 0 ? h('span.progress-bar', { style: { '--v': (bar.minutes / max).toFixed(4) } }) : null),
          h('span.progress-label', {}, bar.label),
          plantsUnder(bar),
          bar.year ? h('span', {}, bar.year) : null,
        ];
        const attrs = { 'data-bar': bar.key, 'data-current': bar.current ? 'true' : undefined };
        if (!bar.entries.length) return h('div.progress-col', attrs, ...inside);
        return h(
          'button.progress-col',
          {
            ...attrs,
            type: 'button',
            'data-key': `bar-${bar.key}`,
            'aria-label': bar.name,
            'aria-expanded': range === 'week' ? String(day === bar.key) : undefined,
            onclick: () => press(bar),
          },
          ...inside,
        );
      }

      function chart(m: ProgressModel): HTMLElement[] {
        const max = Math.max(1, ...m.bars.map((b) => b.minutes));
        const per = { week: 'day', month: 'week', all: 'month' }[m.range];
        const caption = `Focused time per ${per}, ${m.title}`;
        const cell = (scope: string, text: string): HTMLElement => h('th', { scope }, text);
        const rows = m.bars
          .filter((b) => b.entries.length)
          .map((b) => h('tr', {}, cell('row', b.name.split(', ')[0]!), h('td', {}, b.minutes > 0 ? durationText(b.minutes) : ''), h('td', {}, b.plants > 0 ? String(b.plants) : '')));
        return [
          h('div.progress-chart', { role: 'group', 'aria-label': caption, 'data-range': m.range, 'data-empty': m.bars.some((b) => b.minutes > 0) ? undefined : 'true', style: { '--rows': String(Math.min(DAY_PLANTS, Math.max(...m.bars.map((b) => b.plants)))) } }, ...m.bars.map((b) => column(b, max))),
          h(
            'div.visually-hidden',
            {},
            h('table', {}, h('caption', {}, caption), h('thead', {}, h('tr', {}, cell('col', per[0]!.toUpperCase() + per.slice(1)), cell('col', 'Focused time'), cell('col', 'Plants grown'))), h('tbody', {}, ...rows)),
          ),
        ];
      }

      function session(e: SessionLogEntry): HTMLElement {
        const early = e.outcome === 'cancelled';
        const line = [clockTime.format(e.startedAt), durationText(e.focusedMinutes), early ? 'Ended early' : nameOf(e.speciesId)].join(', ');
        return h('li.list-row', { 'data-session-id': e.id }, early ? h('span.progress-no-plant') : picture(e), h('span.list-text', {}, e.taskName, h('span.list-line', {}, line)));
      }

      const dayList = (bar: ProgressBar): HTMLElement =>
        h('section.progress-day', { 'data-day': bar.key }, h('h3.t-state', {}, dayTitle(bar.from, clock.now())), h('ul.list', { role: 'list' }, ...bar.entries.map(session)));

      // ── what and which ───────────────────────────────────────────────────────────────────
      function tasks(m: ProgressModel): HTMLElement | null {
        const top = m.tasks[0];
        if (!top) return null;
        const more = m.tasks.length > TASKS;
        const shown = more && !allTasks ? m.tasks.slice(0, TASKS) : m.tasks;
        const row = (t: (typeof m.tasks)[number]): HTMLElement =>
          h(
            'li.progress-task',
            {},
            h('span.progress-task-name', {}, t.name),
            h('span.leader', { 'aria-hidden': 'true' }),
            h('span.progress-task-time', {}, durationText(t.minutes)),
            h('span.progress-share', { 'aria-hidden': 'true', style: { '--v': (t.minutes / top.minutes).toFixed(4) } }),
          );
        const toggle = (): void => {
          allTasks = !allTasks;
          render();
        };
        return h(
          'section.progress-tasks',
          {},
          h('h3.t-state', {}, 'What you studied'),
          h('ul.list', { role: 'list' }, ...shown.map(row)),
          more ? h('button.btn.progress-more', { type: 'button', 'data-key': 'tasks', 'aria-expanded': String(allTasks), onclick: toggle }, allTasks ? 'Show fewer' : 'Show all') : null,
        );
      }

      function plants(): HTMLElement | null {
        const state = store.get();
        const lines = plantLines(state);
        if (!lines.grown && !lines.pressed) return null;
        const caption = h('p.t-small.progress-caption', {}, lines.grown ?? '');
        const about = (p: PlantInstance): string => `${nameOf(p.speciesId)}, ${p.taskName}`;
        const tile = (p: PlantInstance): HTMLElement => {
          const tell = (): void => setText(caption, about(p));
          const untell = (): void => setText(caption, lines.grown ?? '');
          return h(
            'li',
            {},
            h(
              'button.progress-plant',
              { type: 'button', 'data-plant-id': p.id, 'data-key': `plant-${p.id}`, 'aria-label': about(p), onclick: () => opts.openPlant?.(p), onpointerenter: tell, onpointerleave: untell, onfocus: tell, onblur: untell },
              picture(p),
            ),
          );
        };
        const newest = [...state.plants].sort((a, b) => b.completedAt - a.completedAt);
        return h(
          'section.progress-garden',
          {},
          h('div.progress-heading', {}, h('h3.t-state', {}, 'Plants'), lines.grown ? caption : null),
          newest.length ? h('ul.progress-plants', { role: 'list' }, ...newest.map(tile)) : null,
          lines.pressed
            ? h(
                'button.list-row.progress-pressed',
                { type: 'button', 'data-act': 'pressed', 'data-key': 'pressed', onclick: openBook },
                fragment(LINE_ICONS.book),
                h('span.list-text', {}, 'Pressed flowers', h('span.list-line', {}, lines.pressed)),
                fragment(LINE_ICONS.forward),
              )
            : null,
        );
      }

      const openBook = (): void => panel.push(pressedView(ctx, opts));

      // ── drawing ──────────────────────────────────────────────────────────────────────────
      function render(): void {
        const state = store.get();
        seen = [state.log, state.plants, state.pressed];
        const now = clock.now();
        const m = progressModel(state.log, { range, at: at ?? now, now, weekStartsOn });
        const any = m.earlier || m.later || m.bars.some((b) => b.entries.length);
        const focused = document.activeElement instanceof HTMLElement && page.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;

        empty.hidden = any;
        history.hidden = !any;
        for (const s of segments) s.setAttribute('aria-pressed', String(s.dataset.range === range));
        const something = m.minutes > 0 || m.plants > 0;
        setText(total, something ? durationText(m.minutes) : range === 'month' ? 'Nothing this month.' : 'Nothing this week.');
        total.classList.toggle('is-nothing', !something);
        setText(period, periodLine(m));
        steps.hidden = range === 'all';
        const words = range === 'month' ? 'month' : 'week';
        for (const [i, b] of arrows.entries()) {
          b.setAttribute('aria-label', `${i ? 'Next' : 'Previous'} ${words}`);
          b.setAttribute('aria-disabled', String(!(i ? m.later : m.earlier)));
        }

        pictures.reset();
        clear(rest);
        const open = m.bars.find((b) => b.key === day && b.entries.length);
        const parts = [...(any ? chart(m) : []), open ? dayList(open) : null, tasks(m), plants()];
        rest.append(...parts.filter((p) => p !== null));
        // all time opens on the latest month
        const plot = rest.querySelector<HTMLElement>('.progress-chart');
        if (plot) plot.scrollLeft = plot.scrollWidth;
        if (focused) [...page.querySelectorAll<HTMLElement>('[data-key]')].find((el) => el.dataset.key === focused)?.focus({ preventScroll: true });
      }

      let open = false;
      const off = store.subscribe(() => {
        const s = store.get();
        if (open && (s.log !== seen[0] || s.plants !== seen[1] || s.pressed !== seen[2])) render();
      });
      onOpen = (view) => {
        open = true;
        render();
        if (view === 'pressed') openBook();
      };
      onClose = () => (open = false);
      return () => {
        off();
        pictures.reset();
        onOpen = onClose = null;
      };
    },
  };
}

export interface ShowPlantDeps {
  deps: Pick<UIContext['deps'], 'store' | 'controller' | 'opening'>;
  /** the panel leaves */
  close(): void;
  /** the plant's card beside it (`ui.camera.openCard`); false while it is not on the stage */
  openCard(id: string): boolean;
}

/** Shows a plant with its card, opening its garden first when another one is on view. */
export function showPlant({ deps, close, openCard }: ShowPlantDeps): (plant: Pick<PlantInstance, 'id' | 'sceneryId'>) => void {
  let off: (() => void) | null = null;
  return ({ id, sceneryId }) => {
    off?.();
    off = null;
    close();
    if (deps.store.get().scenery === sceneryId) return void openCard(id);
    deps.controller.showScenery(sceneryId);
    const { opening } = deps;
    if (!opening?.get()) return void openCard(id);
    const stop = opening.subscribe(() => {
      const now = opening.get();
      if (now?.phase === 'opening' && now.id === sceneryId) return;
      stop();
      off = null;
      // another garden was asked for meanwhile, or this one could not be painted
      if (!now && deps.store.get().scenery === sceneryId) openCard(id);
    });
    off = stop;
  };
}
