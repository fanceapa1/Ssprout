import type { SessionSummary } from '../../core/controller';
import { MINUTE_MS } from '../../core/session';
import { PAINTED_ON } from '../../paint';
import { drawPlantView } from '../../plants/view';
import type { UIContext } from '../context';
import { fragment, h, setText, show } from '../dom';
import { inSentence } from '../format';
import { iconSet } from '../icons';
import type { PanelDef, PanelHost } from '../shell/panels';
import { SPOKEN } from './announce';
import { createRenameForm, type RenameForm } from './rename-form';
import { durationText } from './timer-view';

/** The Sessions panel: every session in progress, one press from the timer (ui-revamp.md §6.7). */
export interface SessionRowState {
  id: string;
  taskName: string;
  active: boolean;
  running: boolean;
  /** the row's button: switch (another is active), resume (none is), or none (the active row) */
  action: 'switch' | 'resume' | null;
  totalRemainingMs: number;
  growth: number;
}

export interface SessionsState {
  /** the panel is open */
  visible: boolean;
  rows: SessionRowState[];
  /** three are growing: the note stands in place of *Plant another* */
  limit: boolean;
}

export interface Sessions {
  readonly def: PanelDef;
  /** on every tick and state change; draws nothing while the panel is closed */
  render(): void;
  state(): SessionsState;
}

export const LIMIT_NOTE = 'Three plants can grow at once. Finish one to plant another.';
const PICTURE = 44;
const ICONS = iconSet('line');
const BY_NAME = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

interface Startable {
  startedAt: number;
  taskName: string;
  id: string;
}
/** Oldest start first, so a row never moves on a switch; then the name, then the id. */
export function compareSessionRows(a: Startable, b: Startable): number {
  return a.startedAt - b.startedAt || BY_NAME.compare(a.taskName, b.taskName) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

interface Row {
  el: HTMLLIElement;
  picture: HTMLCanvasElement;
  drawn: string;
  task: HTMLElement;
  line: HTMLElement;
  choose: HTMLButtonElement;
  more: HTMLButtonElement;
  menu: HTMLElement;
  form: RenameForm;
  ending: HTMLElement;
  endingText: HTMLElement;
}

export function createSessions(ctx: UIContext, deps: { panels: PanelHost; start(opener: HTMLElement): void }): Sessions {
  const { controller, getSpecies } = ctx.deps;
  const { panels } = deps;
  const rows = new Map<string, Row>();
  const list = h('ul.list.session-rows', { role: 'list' });
  const anotherText = h('span');
  const another = h('button.btn.session-another', { type: 'button', 'data-act': 'another', 'data-anchor': 'start', onclick: () => deps.start(another) }, fragment(ICONS.plus), anotherText);
  const limit = h('p.session-limit.t-small', {}, LIMIT_NOTE);
  let mounted = false;

  const isOpen = (): boolean => mounted && panels.current()?.id === 'sessions';
  const inOrder = (): SessionSummary[] => [...controller.status().sessions].sort((a, b) => compareSessionRows(a.session, b.session));
  const actionOf = (x: SessionSummary, anyActive: boolean): SessionRowState['action'] => (x.active ? null : anyActive ? 'switch' : 'resume');

  /** what is open under a row: one thing in the whole panel */
  function unfold(row: Row | null, part?: 'menu' | 'form' | 'ending'): void {
    for (const r of rows.values()) {
      show(r.menu, r === row && part === 'menu');
      show(r.form.el, r === row && part === 'form');
      show(r.ending, r === row && part === 'ending');
      r.more.setAttribute('aria-expanded', String(r === row && part !== undefined));
    }
  }

  function createRow(id: string): Row {
    const picture = h('canvas.picture', { 'aria-hidden': 'true' });
    const task = h('span.session-task');
    const line = h('span.list-line');
    const choose = h('button.btn.session-switch', {
      type: 'button',
      onclick() {
        const name = task.textContent ?? '';
        if (!controller.switchTo(id)) return;
        ctx.announce(`Now growing: ${name}.`);
        panels.close();
      },
    });
    const more = h('button.btn.btn-bare.btn-icon', { type: 'button', 'aria-expanded': 'false', onclick: () => unfold(r, r.more.getAttribute('aria-expanded') === 'true' ? undefined : 'menu') }, fragment(ICONS.more));
    const back = (): void => {
      unfold(null);
      more.focus({ preventScroll: true });
    };
    const form = createRenameForm({
      save(name) {
        controller.rename(id, name);
        ctx.announce('Renamed.');
        back();
        render();
      },
      cancel: back,
    });
    const keep = h('button.btn', { type: 'button', 'data-act': 'keep', onclick: back }, 'Cancel');
    const end = h(
      'button.btn',
      {
        type: 'button',
        'data-act': 'end-session',
        onclick() {
          if (controller.cancel(id)) ctx.announce(SPOKEN.ended);
          render();
          if (isOpen()) panels.get('sessions')?.heading.focus({ preventScroll: true });
        },
      },
      'End session',
    );
    const endingText = h('p');
    const ending = h('div.session-fold', { role: 'group', 'aria-label': 'End this session?' }, endingText, keep, end);
    const menu = h(
      'div.session-fold',
      {},
      h('button.btn', { type: 'button', 'data-act': 'rename', onclick: () => (unfold(r, 'form'), form.open(task.textContent ?? '')) }, 'Rename'),
      h('button.btn', { type: 'button', 'data-act': 'end', onclick: () => (unfold(r, 'ending'), keep.focus({ preventScroll: true })) }, 'End session'),
    );
    const el = h('li', { 'data-session-id': id }, h('div.list-row', {}, picture, h('span.list-text', {}, task, line), choose, more), menu, form.el, ending);
    const r: Row = { el, picture, drawn: '', task, line, choose, more, menu, form, ending, endingText };
    for (const part of [menu, form.el, ending]) show(part, false);
    return r;
  }

  function paint(r: Row, x: SessionSummary): void {
    const px = Math.round(PICTURE * Math.min(2, window.devicePixelRatio || 1));
    const growth = Math.round(x.timeline.growth * 200) / 200;
    const key = `${x.session.speciesId}|${x.session.seed}|${growth}|${px}`;
    if (key === r.drawn) return;
    r.drawn = key;
    if (r.picture.width !== px || r.picture.height !== px) {
      r.picture.width = r.picture.height = px;
      r.picture.getContext('2d', PAINTED_ON);
    }
    const draw = (): void => {
      if (r.drawn !== key) return;
      const result = drawPlantView(r.picture, { speciesId: x.session.speciesId, seed: x.session.seed, growth, watering: null, framing: 'growth' });
      if (result.state === 'pending') void result.ready.then((ok) => ok && draw());
    };
    draw();
  }

  function render(): void {
    if (!isOpen()) return;
    const { canStart, session } = controller.status();
    const sessions = inOrder();
    for (const [id, r] of rows) {
      if (sessions.some((x) => x.session.id === id)) continue;
      r.el.remove();
      rows.delete(id);
    }
    sessions.forEach((x, i) => {
      const { id, taskName, speciesId } = x.session;
      const r = rows.get(id) ?? createRow(id);
      rows.set(id, r);
      if (list.children[i] !== r.el) list.insertBefore(r.el, list.children[i] ?? null);
      const left = durationText(Math.ceil(x.timeline.totalRemainingMs / MINUTE_MS));
      setText(r.task, taskName);
      setText(r.line, `${x.running ? 'Growing now' : x.active ? 'Paused' : 'Waiting'}, ${left} left`);
      const action = actionOf(x, session !== null);
      show(r.choose, action !== null);
      setText(r.choose, action === 'resume' ? 'Resume' : 'Switch');
      r.choose.setAttribute('aria-label', action === 'resume' ? `Resume ${taskName}` : `Switch to ${taskName}`);
      // the active one has these in the timer
      show(r.more, action !== null);
      r.more.setAttribute('aria-label', `More for ${taskName}`);
      setText(r.endingText, `Your ${inSentence(getSpecies(speciesId)?.name ?? 'plant')} won’t bloom this time.`);
      r.el.dataset.active = String(x.active);
      paint(r, x);
    });
    show(another, canStart);
    setText(anotherText, session ? 'Plant another' : 'Start another');
    show(limit, !canStart);
    // the last one ended from here
    if (sessions.length === 0) panels.close();
  }

  return {
    def: {
      id: 'sessions',
      title: 'Sessions',
      size: 'narrow',
      side: 'timer',
      phone: 'sheet',
      mount(body) {
        mounted = true;
        body.classList.add('ui');
        body.append(list, another, limit);
      },
      onOpen() {
        unfold(null);
        render();
      },
    },
    render,
    state() {
      const { canStart, session } = controller.status();
      return {
        visible: isOpen(),
        rows: inOrder().map((x) => ({
          id: x.session.id,
          taskName: x.session.taskName,
          active: x.active,
          running: x.running,
          action: actionOf(x, session !== null),
          totalRemainingMs: x.timeline.totalRemainingMs,
          growth: x.timeline.growth,
        })),
        limit: !canStart,
      };
    },
  };
}
