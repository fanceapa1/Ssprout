import { PAINTED_ON } from '../paint/canvas';
import { completionTime } from '../core/session';
import { nextHalfHour, timeOfDay, usualTime, type OccurrenceView } from '../core/schedule';
import type { Scheduler } from '../core/schedule-controller';
import { dayKey } from '../core/session-log';
import { inProgressSessions } from '../core/state';
import {
  CALENDAR_VIEWS,
  calendarItems,
  dayFraction,
  dayMarks,
  daysOf,
  FOLLOW,
  followTarget,
  glideScroll,
  itemsOnDay,
  layoutDay,
  localeWeekStart,
  MIN_BLOCK_MS,
  minuteAt,
  monthGrid,
  noonOf,
  openingMinute,
  weekOpeningMinute,
  shiftAnchor,
  shortTime,
  viewRange,
  wallMinute,
  type CalendarItem,
  type CalendarView,
} from './calendar-model';
import type { UIContext } from './context';
import { fragment, h, setText } from './dom';
import { LINE_ICONS } from './icons';
import { stepDay, uses12h } from './pickers';
import { durationText } from './session/timer-view';
import type { Layout } from './shell/layout';

/**
 * The calendar (docs/systems/calendar.md): what was studied, what grows and what is planned, by day,
 * week or month. Hours on a desk, lists on a phone; the month is one grid for both.
 */

/** `timeChosen`: the person pointed at that hour, so another day keeps it */
export type NewPlanAt = { date: string; time: string; timeChosen?: boolean };
export type EditTarget = NewPlanAt | { occurrence: OccurrenceView };

export interface CalendarDeps {
  scheduler: Scheduler;
  /** open the plan editor for a new session at a date and time, or for an occurrence */
  edit(target: EditTarget, opener: HTMLElement | null): void;
  /** hours on `desk`, lists on `phone` and `rail` (default: hours) */
  layout?: Pick<Layout, 'mode' | 'onChange'>;
  /** per-device storage for the chosen view (default: localStorage, guarded) */
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** first day of the week (default: from the locale, else Monday) */
  weekStartsOn?: number;
}

export interface CalendarItemState {
  id: string;
  kind: CalendarItem['kind'];
  status: string;
  date: string;
  title: string;
  occurrence: string | null;
  occurrenceStatus: string | null;
}

export interface CalendarState {
  view: CalendarView;
  /** the anchor day, `YYYY-MM-DD` */
  date: string;
  weekStartsOn: number;
  title: string;
  /** the days on screen */
  days: string[];
  items: CalendarItemState[];
  /** today's day window follows now (until the hours are scrolled by hand, ADR 0191) */
  follow: boolean;
}

export interface Calendar {
  readonly el: HTMLElement;
  /** draws what changed; nothing while hidden */
  render(): void;
  setView(view: CalendarView): void;
  /** show the day containing `date` (a key or epoch ms), keeping the view */
  go(date: string | number): void;
  /** *Plan a session*, as its button does */
  plan(): void;
  /** on screen again: `fresh` opens at now, else exactly as it was left */
  show(fresh?: boolean): void;
  /** on a phone: a plan just saved, brought into view with the focus on it */
  reveal(plan: Pick<OccurrenceView, 'key' | 'date'>): void;
  /** off screen: keeps the scroll and the focus for `show`, and stops drawing */
  hide(): void;
  state(): CalendarState;
  dispose(): void;
}

export const VIEW_KEY = 'studysprout:calendar-view';
const VIEW_WORDS: Record<CalendarView, string> = { day: 'Day', week: 'Week', month: 'Month' };
const MIN = 60_000;
/** height of an hour, in px at the usual text size (calendar.css has the same in rem) */
const HOUR_PX = { day: 56, week: 48 } as const;
/** keys that scroll the hours */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
/** the Progress panel's size, so a plant is painted once for both */
const PICTURE = 60;
/** plants in a month's day before the rest become a number */
const DAY_PLANTS = 3;

const defaultStorage = (): Pick<Storage, 'getItem' | 'setItem'> | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

function readView(storage: Pick<Storage, 'getItem'> | null): CalendarView | null {
  try {
    const v = storage?.getItem(VIEW_KEY);
    return (CALENDAR_VIEWS as readonly string[]).includes(v ?? '') ? (v as CalendarView) : null;
  } catch {
    return null;
  }
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o);
const F = {
  time: fmt({ hour: 'numeric', minute: '2-digit' }),
  hour: fmt({ hour: 'numeric' }),
  dayTitle: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
  dayShort: fmt({ weekday: 'short', day: 'numeric', month: 'short' }),
  dayMonth: fmt({ day: 'numeric', month: 'long' }),
  dayMonthShort: fmt({ day: 'numeric', month: 'short' }),
  month: fmt({ month: 'long', year: 'numeric' }),
  weekday: fmt({ weekday: 'short' }),
  weekdayNarrow: fmt({ weekday: 'narrow' }),
  dayNum: fmt({ day: 'numeric' }),
  full: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
};

/** "9 AM" or "09:00" */
const hourName = (hr: number): string => (uses12h() ? F.hour : F.time).format(new Date(2026, 0, 1, hr));

/** "19 – 25 October" (or across months). */
function weekTitle(days: string[], f: Intl.DateTimeFormat): string {
  return f.formatRange(new Date(noonOf(days[0]!)), new Date(noonOf(days[days.length - 1]!)));
}

export function createCalendar(ctx: UIContext, deps: CalendarDeps): Calendar {
  const { store, clock, getSpecies } = ctx.deps;
  const { scheduler } = deps;
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const weekStartsOn =
    deps.weekStartsOn ?? localeWeekStart(typeof navigator === 'undefined' ? undefined : navigator.language);
  const lists = () => (deps.layout?.mode() ?? 'desk') !== 'desk';

  /** what was chosen on this device; without a choice the layout decides */
  let chosen = readView(storage);
  const viewNow = (): CalendarView => chosen ?? (lists() ? 'day' : 'week');
  let anchor = noonOf(dayKey(clock.now()));
  let current: CalendarState = { view: viewNow(), date: dayKey(anchor), weekStartsOn, title: '', days: [], items: [], follow: false };
  let shown = true;
  /** what `hide` keeps for `show` */
  let kept: { top: number; focus: string | null; now: boolean } | null = null;
  /** the view/day the timeline was last opened at (it scrolls to a sensible window only then) */
  let openedFor = '';
  /** today's day window keeps up with now (ADR 0191) */
  let follow = false;
  /** the arrows turned the week: it opens at today or its first day, not at the anchor */
  let turned = false;
  /** where we last put each timeline's scroll (a scroll elsewhere is the person's) */
  const lastSet = new WeakMap<HTMLElement, number>();
  /** put the hours' scroll somewhere ourselves (not the person's scroll) */
  const setScroll = (tl: HTMLElement, y: number) => {
    tl.scrollTop = y;
    lastSet.set(tl, tl.scrollTop);
  };
  /** a gentle glide of the hours in progress */
  let glide: { from: number; to: number; start: number } | null = null;
  let glideRaf: number | null = null;
  const reduced = () => ctx.deps.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ── the bar ────────────────────────────────────────────────────────────────────────────
  const viewButtons = CALENDAR_VIEWS.map((v) => h('button.cal-tab', { type: 'button', 'data-view': v, onclick: () => setView(v) }, VIEW_WORDS[v]));
  const prev = h('button.btn.btn-bare.btn-icon', { type: 'button', 'data-act': 'prev', onclick: () => step(-1) }, fragment(LINE_ICONS.back));
  const next = h('button.btn.btn-bare.btn-icon', { type: 'button', 'data-act': 'next', onclick: () => step(1) }, fragment(LINE_ICONS.forward));
  const todayBtn = h('button.btn.btn-bare.cal-today', { type: 'button', 'data-act': 'today', onclick: () => go(clock.now()) }, 'Today');
  const titleShort = h('span', { 'aria-hidden': 'true' });
  const titleFull = h('span.visually-hidden', { 'aria-live': 'polite' });
  const add = h('button.btn.cal-add', { type: 'button', 'data-act': 'plan', 'data-anchor': 'schedule-add', onclick: () => plan() }, fragment(LINE_ICONS.plus), 'Plan a session');
  const bar = h(
    'div.cal-bar',
    {},
    h('div.seg.cal-views', { role: 'group', 'aria-label': 'View' }, ...viewButtons),
    h('div.cal-nav', {}, prev, todayBtn, next),
    h('h3.cal-title', {}, titleShort, titleFull),
  );
  const body = h('div.cal-body');
  const el = h('div.calendar.ui', {}, bar, body);

  const plan = (): void => deps.edit(planAt(), add);
  /** Today at the next half hour, or the day on view at the usual hour. */
  function planAt(): NewPlanAt {
    const now = clock.now();
    const today = dayKey(now);
    const date = viewNow() === 'day' ? dayKey(anchor) : today;
    return { date, time: date === today ? nextHalfHour(now) : usualTime(store.get().schedules) };
  }

  function setView(v: CalendarView): void {
    if (v === viewNow() && v === chosen) return;
    const same = v === viewNow();
    chosen = v;
    try {
      storage?.setItem(VIEW_KEY, v);
    } catch {
      /* private mode: the choice lasts for this page */
    }
    if (same) return;
    openedFor = '';
    follow = false;
    turned = false;
    render();
    ctx.changed();
  }

  function go(date: string | number): void {
    anchor = noonOf(typeof date === 'number' ? dayKey(date) : date);
    openedFor = ''; // asked for a day: open its window afresh (today's follows now again)
    follow = false;
    turned = false;
    if (kept) kept.now = false;
    render();
  }

  /** a phone's day has its week on a strip, so its arrows turn the week */
  const unit = (): CalendarView => (viewNow() === 'day' && lists() ? 'week' : viewNow());
  function step(dir: number): void {
    anchor = shiftAnchor(unit(), anchor, dir);
    turned = true;
    follow = false; // another day: today's window, if it comes back, opens following again
    render();
  }

  // ── words ──────────────────────────────────────────────────────────────────────────────
  const time = (t: number) => F.time.format(t);
  const passed = (i: CalendarItem) => i.status === 'missed' || i.status === 'dismissed';
  const early = (i: CalendarItem) => i.status === 'cancelled' || i.status === 'ended';
  const plantOf = (i: CalendarItem) => (i.speciesId ? (getSpecies(i.speciesId)?.name ?? null) : null);

  /** A state that is not plain from the block's colour alone. */
  function wordOf(i: CalendarItem): string | null {
    if (passed(i)) return 'Passed';
    if (early(i)) return 'Ended early';
    if (i.status === 'waiting') return 'Waiting';
    return null;
  }

  function growingUntil(i: CalendarItem): number | null {
    const s = i.status === 'growing' ? inProgressSessions(store.get()).find((x) => x.id === i.id) : undefined;
    return s ? completionTime(s) : null;
  }

  const grownNow = (i: CalendarItem) => i.kind === 'session' && i.status === 'completed' && i.speciesId !== null;

  /** A list row's second line. */
  function lineOf(i: CalendarItem): string {
    if (i.status === 'growing') {
      const until = growingUntil(i);
      return until === null ? 'Growing now' : `Growing now, ends ${time(until)}`;
    }
    if (i.status === 'waiting') return `Waiting, started ${time(i.start)}`;
    if (i.status === 'due') return `Planned for ${time(i.start)}, ready to start`;
    if (i.kind === 'scheduled' && !passed(i) && !early(i)) return `Planned for ${time(i.start)}`;
    if (i.kind === 'scheduled') return `${wordOf(i)}, planned for ${time(i.start)}`;
    const span = `${time(i.start)} to ${time(i.end)}`;
    return early(i) ? `Ended early, ${span}` : span;
  }

  const lengthOf = (i: CalendarItem): string => (i.minutes === null || passed(i) ? '' : durationText(i.minutes));

  function blockLabel(i: CalendarItem): string {
    const plant = i.kind === 'session' && i.status === 'completed' ? `${plantOf(i) ?? 'a plant'} grown${i.occurrence ? ', as planned' : ''}` : '';
    return [i.title, lineOf(i), lengthOf(i), plant].filter(Boolean).join(', ');
  }

  // ── the hours (desk) ───────────────────────────────────────────────────────────────────
  function block(i: CalendarItem, f: { top: number; height: number }, col: number, cols: number, at: number, week: boolean): HTMLElement {
    // as many whole lines as the block's height holds: never a line cut in half
    const px = f.height * 24 * HOUR_PX[week ? 'week' : 'day'];
    const lines = Math.max(1, Math.floor((px - 5) / 15));
    const word = wordOf(i);
    // a longer name needs both lines for itself
    const second = !week ? null : word && lines > (i.title.length > 12 ? 2 : 1) ? 'word' : !word && lines > 2 ? 'time' : null;
    const attrs = {
      style: {
        '--t': `${(f.top * 100).toFixed(4)}%`,
        '--h': `${(f.height * 100).toFixed(4)}%`,
        '--l': `${((col / cols) * 100).toFixed(3)}%`,
        '--w': `${(100 / cols).toFixed(3)}%`,
        '--lines': String(second ? lines - 1 : lines),
      },
      'data-kind': i.kind,
      'data-status': i.status,
      'data-id': i.id,
      'data-second': second ?? undefined,
      'data-occurrence': i.occurrence?.key,
      'data-occurrence-status': i.occurrence && i.kind !== 'scheduled' ? i.occurrence.status : undefined,
      // blocks sharing a column (a week's, or a day's sessions side by side) grow to be read
      'data-narrow': cols > 1 ? 'true' : undefined,
      // the last days of a week grow leftwards, so they stay inside the hours
      'data-flip': (week ? at > 4 : cols > 1 && col === cols - 1) ? 'true' : undefined,
      'aria-label': blockLabel(i),
    };
    const meta = [word, lengthOf(i), i.kind === 'session' && !word ? plantOf(i) : i.status === 'growing' ? 'Growing now' : null].filter(Boolean).join(', ');
    const content = [
      h('span.cal-block-time', { 'aria-hidden': 'true' }, week || cols > 1 ? shortTime(i.start, F.time) : time(i.start)),
      h('span.cal-block-title', { 'aria-hidden': 'true' }, i.title),
      week || cols > 1 ? null : h('span.leader', { 'aria-hidden': 'true' }),
      word ? h('span.cal-block-word', { 'aria-hidden': 'true' }, word) : null,
      h('span.cal-block-meta', { 'aria-hidden': 'true' }, meta),
      // room for the plant it grew
      !week && cols === 1 && lines > 1 && grownNow(i) ? picture(i) : null,
    ];
    if (i.kind !== 'scheduled') return h('div.cal-block', { ...attrs, role: 'img', tabindex: week || cols > 1 ? 0 : undefined }, ...content);
    const b = h('button.cal-block', { ...attrs, type: 'button' }, ...content);
    b.addEventListener('click', () => deps.edit({ occurrence: i.occurrence! }, b));
    return b;
  }

  /** One day's column. The now line comes first and lies behind the blocks: it never crosses words. */
  function column(date: string, items: CalendarItem[], now: number, at: number, week: boolean): HTMLElement {
    const col = h('div.cal-col', { 'data-date': date, 'data-today': String(date === dayKey(now)) });
    if (date === dayKey(now)) {
      col.append(h('div.cal-now', { style: { top: `${(dayFraction(now, now, date).top * 100).toFixed(4)}%` }, 'aria-hidden': 'true' }));
    }
    // placed on the day's 24-hour wall-clock face, as the hours are labelled (ADR 0210)
    for (const p of layoutDay(items, date, MIN_BLOCK_MS[week ? 'week' : 'day'])) col.append(block(p.item, p, p.col, p.cols, at, week));
    col.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('.cal-block')) return;
      const r = col.getBoundingClientRect();
      const y = r.height > 0 ? (e.clientY - r.top) / r.height : 0;
      deps.edit({ date, time: timeOfDay(minuteAt(y)), timeChosen: true }, add);
    });
    return col;
  }

  function hours(days: string[], items: CalendarItem[], now: number): HTMLElement {
    const week = days.length > 1;
    const tl = h('div.cal-timeline', { tabindex: 0, role: 'group', 'aria-label': week ? 'Hours of the week' : 'Hours of the day' });
    // the hours moved by hand: the window stops following now (ADR 0191)
    const mine = () => {
      follow = false;
      stopGlide();
    };
    tl.addEventListener('wheel', mine, { passive: true });
    tl.addEventListener('touchmove', mine, { passive: true });
    tl.addEventListener('keydown', (e) => {
      if (SCROLL_KEYS.has(e.key)) mine();
    });
    tl.addEventListener(
      'scroll',
      () => {
        // only the person's own scroll stops following: not one we made (a glide, a redraw
        // putting the window back), and not a late event from a timeline a redraw replaced
        if (!tl.isConnected || tl !== body.querySelector('.cal-timeline') || glide !== null) return;
        if (Math.abs(tl.scrollTop - (lastSet.get(tl) ?? tl.scrollTop)) > 2) follow = false;
      },
      { passive: true },
    );
    const rail = h('div.cal-hours', { 'aria-hidden': 'true' });
    for (let hr = 1; hr < 24; hr++) {
      rail.append(h('span.cal-hour', { style: { top: `${((hr / 24) * 100).toFixed(4)}%` } }, hourName(hr)));
    }
    const cols = h('div.cal-cols', { 'data-days': days.length }, ...days.map((d, i) => column(d, itemsOnDay(items, d), now, i, week)));
    if (week) tl.append(weekHead(days, now));
    tl.append(h('div.cal-grid', { 'data-days': days.length }, rail, cols));
    return tl;
  }

  function weekHead(days: string[], now: number): HTMLElement {
    return h(
      'div.cal-weekhead',
      {},
      ...days.map((d) =>
        h(
          'button.cal-dayhead',
          { type: 'button', 'data-date': d, 'aria-current': d === dayKey(now) ? 'date' : undefined, 'aria-label': `Open ${F.full.format(noonOf(d))}`, onclick: () => openDay(d) },
          h('span.cal-dayhead-name', {}, F.weekday.format(noonOf(d))),
          ' ',
          h('span.cal-dayhead-num', {}, F.dayNum.format(noonOf(d))),
        ),
      ),
    );
  }

  function openDay(date: string): void {
    anchor = noonOf(date);
    openedFor = '';
    if (viewNow() !== 'day') setView('day');
    else render();
    body.querySelector<HTMLElement>('.cal-timeline, .cal-chip[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  // ── the lists (phone, rail) ────────────────────────────────────────────────────────────
  function picture(i: CalendarItem): HTMLElement {
    return i.speciesId ? plantPicture(i.speciesId, i.seed ?? 0) : h('span.cal-row-plan', { 'aria-hidden': 'true' });
  }
  function plantPicture(id: string, seed: number): HTMLElement {
    const canvas = h('canvas.picture.cal-plant', { 'aria-hidden': 'true', 'data-species-id': id });
    const opts = { w: PICTURE, h: PICTURE, dpr: typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, seed };
    // painted once and then left alone: kept out of the GPU's memory (ADR 0431)
    canvas.getContext('2d', PAINTED_ON);
    // until it is painted, a seed stands there (progress.css)
    const paint = () => {
      const done = ctx.previews.paintReady(canvas, id, opts);
      canvas.dataset.picture = done ? 'painted' : 'waiting';
      return done;
    };
    if (!paint()) void ctx.previews.whenReady(id, opts).then((ok) => ok && canvas.isConnected && paint());
    return canvas;
  }

  function row(i: CalendarItem): HTMLElement {
    const attrs = {
      'data-kind': i.kind,
      'data-status': i.status,
      'data-id': i.id,
      'data-occurrence': i.occurrence?.key,
      'data-occurrence-status': i.occurrence && i.kind !== 'scheduled' ? i.occurrence.status : undefined,
    };
    // the spaces and commas are for the spoken name; the layout does not show them
    const length = lengthOf(i);
    const text = h(
      'span.list-text',
      {},
      h('span.cal-row-name', {}, i.title),
      h('span.visually-hidden', {}, ', '),
      h('span.list-line', {}, lineOf(i)),
      length ? h('span.leader', { 'aria-hidden': 'true' }) : null,
      length ? h('span.cal-row-length', {}, h('span.visually-hidden', {}, ', '), length) : null,
    );
    const content = [picture(i), text];
    if (i.kind !== 'scheduled') return h('li', {}, h('div.list-row.cal-row', attrs, ...content));
    const b = h('button.list-row.cal-row', { ...attrs, type: 'button' }, ...content);
    b.addEventListener('click', () => deps.edit({ occurrence: i.occurrence! }, b));
    return h('li', {}, b);
  }

  const list = (items: CalendarItem[]) => h('ul.list.cal-list', {}, ...items.map(row));
  const nothing = (words: string) => h('p.cal-empty', {}, words);

  /** The week of the day on view: a day each, the arrows turn it. */
  function strip(now: number): HTMLElement {
    const chosenDay = dayKey(anchor);
    const el = h('div.cal-strip', { role: 'group', 'aria-label': 'Day' });
    for (const d of daysOf(viewRange('week', anchor, weekStartsOn))) {
      const t = noonOf(d);
      el.append(
        h(
          'button.cal-chip',
          {
            type: 'button',
            tabindex: d === chosenDay ? 0 : -1,
            'data-date': d,
            'aria-pressed': String(d === chosenDay),
            'aria-current': d === dayKey(now) ? 'date' : undefined,
            'aria-label': F.full.format(t),
            onclick: () => pick(d),
          },
          h('span.cal-chip-name', {}, F.weekdayNarrow.format(t)),
          h('span.cal-chip-num', {}, F.dayNum.format(t)),
        ),
      );
    }
    el.addEventListener('keydown', walk);
    return el;
  }

  function dayList(items: CalendarItem[], now: number): HTMLElement[] {
    return [strip(now), items.length ? list(items) : nothing('Nothing on this day.')];
  }

  function weekList(days: string[], items: CalendarItem[], now: number): HTMLElement[] {
    if (items.length === 0) return [nothing('Nothing this week.')];
    return days.map((d) => {
      const own = items.filter((i) => dayKey(Math.max(i.start, noonOf(days[0]!) - 12 * 60 * MIN)) === d);
      const t = noonOf(d);
      const name = h(
        'button.cal-daytitle',
        { type: 'button', 'data-date': d, 'aria-current': d === dayKey(now) ? 'date' : undefined, 'aria-label': F.dayTitle.format(t), onclick: () => openDay(d) },
        h('span.cal-date-name', {}, F.weekday.format(t)),
        h('span.cal-date-num', {}, F.dayNum.format(t)),
      );
      return h('section.cal-weekday', { 'data-date': d, 'data-empty': String(own.length === 0) }, h('h4', {}, name), own.length ? list(own) : null);
    });
  }

  // ── the month ──────────────────────────────────────────────────────────────────────────
  function month(items: CalendarItem[], now: number): HTMLElement {
    const grid = monthGrid(anchor, weekStartsOn);
    const thisMonth = new Date(anchor).getMonth();
    const names = h('div.cal-weekdays', { 'aria-hidden': 'true' }, ...grid[0]!.map((d) => h('span', {}, F.weekday.format(noonOf(d)))));
    const weeks = h('div.cal-weeks', { style: { '--rows': String(grid.length) } });
    for (const d of grid.flat()) {
      const t = noonOf(d);
      const marks = dayMarks(items, d);
      const grown = marks.blooms.length;
      const signs = h('span.cal-signs', { 'aria-hidden': 'true' });
      const pictures = lists() ? 1 : DAY_PLANTS;
      for (const b of marks.blooms.slice(0, grown > pictures ? 1 : grown)) signs.append(plantPicture(b.speciesId, b.seed));
      if (grown > pictures) signs.append(h('span.cal-count', {}, String(grown)));
      if (marks.growing) signs.append(h('span.cal-growing', {}, fragment(LINE_ICONS.sprout)));
      if (marks.planned) signs.append(h('span.cal-planned'));
      const spoken = [
        F.full.format(t),
        grown ? `${grown} ${grown === 1 ? 'plant' : 'plants'} grown` : '',
        marks.minutes ? `${durationText(marks.minutes)} studied` : '',
        marks.growing ? 'growing now' : '',
        marks.planned ? `${marks.planned} planned` : '',
      ];
      weeks.append(
        h(
          'button.cal-day',
          {
            type: 'button',
            tabindex: d === dayKey(anchor) ? 0 : -1,
            'data-date': d,
            'data-other': String(new Date(t).getMonth() !== thisMonth),
            'data-blooms': grown,
            'aria-current': d === dayKey(now) ? 'date' : undefined,
            'aria-label': spoken.filter(Boolean).join(', '),
            onclick: () => openDay(d),
          },
          h('span.cal-daynum', {}, F.dayNum.format(t)),
          signs,
          marks.minutes ? h('span.cal-mins', {}, durationText(marks.minutes)) : null,
        ),
      );
    }
    weeks.addEventListener('keydown', walk);
    return h('div.cal-month', {}, names, weeks);
  }

  /** Another day of the strip or the month, keeping the focus on it. */
  function pick(date: string): void {
    anchor = noonOf(date);
    render();
    body.querySelector<HTMLElement>(`:is(.cal-chip, .cal-day)[data-date="${date}"]`)?.focus({ preventScroll: true });
  }
  function walk(e: KeyboardEvent): void {
    const from = (e.target as HTMLElement).closest<HTMLElement>('[data-date]')?.dataset.date;
    const to = from ? stepDay(from, e.key, weekStartsOn, e.shiftKey) : null;
    if (!to) return;
    e.preventDefault();
    pick(to);
  }

  /** A selector that finds the same control again after a redraw (null: nothing to keep). */
  function focusKey(at: HTMLElement): string | null {
    const esc = (v: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v);
    if (at.matches('[data-id]')) return `[data-id="${esc(at.dataset.id!)}"]`;
    if (at.matches('[data-date]')) return `${at.tagName.toLowerCase()}.${at.classList[0]}[data-date="${esc(at.dataset.date!)}"]`;
    if (at.matches('.cal-timeline')) return '.cal-timeline';
    return null;
  }
  const focusInside = (): string | null => {
    const at = document.activeElement;
    return at instanceof HTMLElement && body.contains(at) ? focusKey(at) : null;
  };

  // ── following now (ADR 0191), in wall-clock minutes (ADR 0210) ─────────────────────────────
  /** a wall minute's offset in the hours' scroller (px), from the grid's own box */
  function minuteOffset(tl: HTMLElement, minute: number): number {
    // a week's names stay above the hours, so they are not part of the way down
    const height = tl.querySelector<HTMLElement>('.cal-grid')?.offsetHeight || tl.scrollHeight;
    return (minute / 1440) * height;
  }
  /** how much of the day the hours show at once, under a week's names */
  function minutesInView(tl: HTMLElement): number | undefined {
    const height = tl.querySelector<HTMLElement>('.cal-grid')?.offsetHeight;
    return height ? ((tl.clientHeight - (tl.scrollHeight - height)) / height) * 1440 : undefined;
  }
  const nowOffset = (tl: HTMLElement, now: number) => minuteOffset(tl, wallMinute(now));
  function nowInWindow(tl: HTMLElement, now: number): boolean {
    const y = nowOffset(tl, now);
    return y >= tl.scrollTop && y <= tl.scrollTop + tl.clientHeight;
  }
  /** glide the window on when now is about to leave it */
  function keepUp(tl: HTMLElement, now: number): void {
    const grid = tl.querySelector<HTMLElement>('.cal-grid');
    const lead = ((grid?.offsetHeight || tl.scrollHeight) * FOLLOW.leadMinutes) / 1440;
    const to = followTarget(nowOffset(tl, now), tl.scrollTop, tl.clientHeight, tl.scrollHeight - tl.clientHeight, lead);
    if (to === null) return;
    if (glide && Math.abs(glide.to - to) < 1) return;
    if (reduced() || typeof requestAnimationFrame !== 'function') {
      stopGlide();
      setScroll(tl, to);
      return;
    }
    glide = { from: tl.scrollTop, to, start: typeof performance === 'undefined' ? Date.now() : performance.now() };
    glideRaf ??= requestAnimationFrame(stepGlide);
  }
  function stepGlide(ts: number): void {
    glideRaf = null;
    const tl = body.querySelector<HTMLElement>('.cal-timeline');
    if (!glide || !tl) return void (glide = null);
    const y = glideScroll(glide.from, glide.to, ts - glide.start, FOLLOW.glideMs);
    setScroll(tl, y);
    if (y === glide.to) glide = null;
    else glideRaf = requestAnimationFrame(stepGlide);
  }
  function stopGlide(): void {
    glide = null;
    if (glideRaf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(glideRaf);
    glideRaf = null;
  }

  // ── render ─────────────────────────────────────────────────────────────────────────────
  /** what the last drawing was made from: another change of the garden's state leaves it alone (ADR 0428) */
  let drawnFrom: readonly unknown[] = [];
  function render(): void {
    if (shown) draw();
  }
  function draw(): void {
    const now = clock.now();
    const state = store.get();
    const view = viewNow();
    const compact = lists();
    const inputs = () => [state.log, state.session, state.waiting, state.schedules, view, compact, anchor, Math.floor(now / MIN)];
    const scrolls = view === 'week' || (view === 'day' && !compact);
    if ((!scrolls || openedFor !== '') && inputs().every((x, i) => x === drawnFrom[i])) return;
    // following today past midnight: turn to the new day, still following
    let rolled = false;
    if (follow && view === 'day' && dayKey(anchor) < dayKey(now)) {
      anchor = noonOf(dayKey(now));
      openedFor = '';
      rolled = true;
    }
    const range = viewRange(view, anchor, weekStartsOn);
    const items = calendarItems(state, scheduler.occurrences(range), range, now);
    const days = view === 'day' ? [dayKey(anchor)] : daysOf(range);

    el.dataset.view = view;
    el.dataset.lists = String(compact);
    // the button stands after the list, and in the bar beside the hours
    if (compact ? add.parentElement !== el : add.parentElement !== bar) (compact ? el : bar).append(add);
    for (const b of viewButtons) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    prev.setAttribute('aria-label', `Previous ${unit()}`);
    next.setAttribute('aria-label', `Next ${unit()}`);
    const title = view === 'day' ? F.dayTitle.format(anchor) : view === 'week' ? weekTitle(days, F.dayMonth) : F.month.format(anchor);
    setText(titleFull, title);
    const short = view === 'day' ? (compact ? F.month.format(anchor) : F.dayShort.format(anchor)) : view === 'week' ? weekTitle(days, F.dayMonthShort) : title;
    setText(titleShort, short);

    const before = body.querySelector<HTMLElement>('.cal-timeline');
    const keepScroll = kept?.top ?? before?.scrollTop ?? 0;
    // the hours are redrawn every minute: keyboard focus inside them stays where it was
    const focused = focusInside();
    if (view === 'month') body.replaceChildren(month(items, now));
    else if (compact) body.replaceChildren(...(view === 'day' ? dayList(items, now) : weekList(days, items, now)));
    else {
      const tl = hours(days, items, now);
      body.replaceChildren(tl);
      if (items.length === 0) body.append(h('p.visually-hidden', {}, view === 'day' ? 'Nothing on this day.' : 'Nothing this week.'));
      openHours(tl, days, items, now, keepScroll, rolled);
    }
    if (compact) openList(view, days, now);
    if (focused) body.querySelector<HTMLElement>(focused)?.focus({ preventScroll: true });

    drawnFrom = inputs();
    current = {
      view,
      date: dayKey(anchor),
      weekStartsOn,
      title,
      days,
      follow,
      items: items.map((i) => ({
        id: i.id,
        kind: i.kind,
        status: i.status,
        date: dayKey(i.start),
        title: i.title,
        occurrence: i.occurrence?.key ?? null,
        occurrenceStatus: i.occurrence?.status ?? null,
      })),
    };
  }

  /** Scroll new hours to where the old ones were, or to a sensible hour when they are first shown. */
  function openHours(tl: HTMLElement, days: string[], items: CalendarItem[], now: number, keepScroll: number, rolled: boolean): void {
    const day = days.length === 1;
    const key = `${day ? 'day' : 'week'}|${days[0]}`;
    const isToday = day && days[0] === dayKey(now);
    const fit = () => {
      if (openedFor === key) {
        setScroll(tl, keepScroll);
        if (follow && isToday) keepUp(tl, now);
        return;
      }
      // a day opens around now; a week on its earliest work, with now in sight
      stopGlide();
      const m = rolled ? Math.max(0, wallMinute(now) - FOLLOW.leadMinutes) : day ? openingMinute(items, days, now) : weekOpeningMinute(items, days, now, minutesInView(tl));
      setScroll(tl, minuteOffset(tl, m));
      if (tl.scrollHeight > 0) {
        openedFor = key;
        follow = isToday && nowInWindow(tl, now);
      }
    };
    fit();
    if (tl.scrollHeight === 0 && typeof requestAnimationFrame === 'function') requestAnimationFrame(fit);
  }

  /** A list that is first shown opens at its top, a week at its day (docs/systems/calendar.md › Lists). */
  function openList(view: CalendarView, days: string[], now: number): void {
    const box = el.closest<HTMLElement>('.shell-body');
    const key = view === 'week' ? `list|${days[0]}` : `list|${view}`;
    if (!box?.clientHeight || openedFor === key) return;
    openedFor = key;
    const day = dayKey(turned ? now : anchor);
    const at = view === 'week' && day !== days[0] ? body.querySelector<HTMLElement>(`.cal-weekday[data-date="${day}"]`) : null;
    box.scrollTop = at ? topIn(box, at) - pinned(bar) : 0;
  }
  const topIn = (box: HTMLElement, at: HTMLElement) => at.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  /** what a control that stays put covers of the list */
  const pinned = (at: HTMLElement) => (getComputedStyle(at).position === 'sticky' ? at.offsetHeight : 0);

  function reveal(plan: Pick<OccurrenceView, 'key' | 'date'>): void {
    if (!lists()) return;
    if (!current.days.includes(plan.date)) go(plan.date);
    const at = [...body.querySelectorAll<HTMLElement>('.cal-row, .cal-day')].find((x) => x.dataset.occurrence === plan.key || (x.matches('.cal-day') && x.dataset.date === plan.date));
    if (!at) return;
    at.dataset.saved = 'true';
    if (document.activeElement === null || document.activeElement === document.body) at.focus({ preventScroll: true });
    // a frame on, the panel has its navigation back and its final height
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => bring(at));
    else bring(at);
  }
  /** Scroll just far enough to show a row, with its day's name when there is room. */
  function bring(at: HTMLElement): void {
    const box = el.closest<HTMLElement>('.shell-body');
    if (!box || !at.isConnected) return;
    const gap = 12;
    const highest = topIn(box, at.closest<HTMLElement>('.cal-weekday') ?? at) - pinned(bar);
    const lowest = topIn(box, at) + at.offsetHeight + pinned(add) + 2 * gap - box.clientHeight;
    const to = Math.max(lowest, Math.min(highest, box.scrollTop));
    if (Math.abs(to - box.scrollTop) < 1) return;
    if (reduced() || !box.scrollTo) box.scrollTop = to;
    else box.scrollTo({ top: to, behavior: 'smooth' });
  }

  function hide(): void {
    if (!shown) return;
    const range = viewRange(viewNow(), anchor, weekStartsOn);
    const now = clock.now();
    kept = { top: body.querySelector('.cal-timeline')?.scrollTop ?? 0, focus: focusInside(), now: now >= range.from && now < range.to };
    stopGlide();
    shown = false;
  }

  function show(fresh = false): void {
    const was = kept;
    if (fresh) {
      // left on today, opened on another day: today again, not the day it was
      if (was?.now) anchor = noonOf(dayKey(clock.now()));
      kept = null;
      openedFor = '';
      follow = false;
    }
    shown = true;
    drawnFrom = [];
    draw();
    kept = null;
    const nobody = document.activeElement === null || document.activeElement === document.body;
    if (!fresh && was?.focus && nobody) body.querySelector<HTMLElement>(was.focus)?.focus({ preventScroll: true });
  }

  // the now line moves and growing blocks lengthen; time comes from the clock, this only re-reads it
  let lastMinute = Math.floor(clock.now() / MIN);
  const timer = setInterval(() => {
    const m = Math.floor(clock.now() / MIN);
    if (m === lastMinute) return;
    lastMinute = m;
    if (el.isConnected) render();
  }, 15_000);
  const offLayout = deps.layout?.onChange(() => {
    openedFor = '';
    follow = false;
    render();
  });

  draw();
  return {
    el,
    render,
    setView,
    go,
    plan,
    show,
    reveal,
    hide,
    state: () => {
      if (!shown) draw();
      return { ...current, follow };
    },
    dispose() {
      clearInterval(timer);
      offLayout?.();
      stopGlide();
    },
  };
}
