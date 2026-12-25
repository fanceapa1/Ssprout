import { recommendPlans } from '../core/plans';
import { addDays, isDateKey, isTimeOfDay, localTime, nextHalfHour, usualTime, type OccurrenceView, type Repeat } from '../core/schedule';
import type { Scheduler } from '../core/schedule-controller';
import type { EditScope, ScheduleEdit } from '../core/schedule-reducer';
import { GOAL_PRESETS, isValidGoalMinutes, MAX_GOAL_MINUTES, MIN_GOAL_MINUTES } from '../core/session';
import { dayKey } from '../core/session-log';
import type { NewPlanAt } from './calendar';
import { localeWeekStart, noonOf, viewRange } from './calendar-model';
import type { UIContext } from './context';
import { clear, h, setText, show } from './dom';
import { createDayPicker, createTimePicker, type PickerSurface } from './pickers';
import { createRecentNames } from './recent-names';
import type { Layout } from './shell/layout';
import type { Panel } from './shell/panels';

/**
 * *Plan a session*: a view inside the calendar's panel (docs/systems/calendar.md › The editor). The
 * plant and its spot are chosen when the session starts, not here.
 */

export interface ScheduleEditorDeps {
  scheduler: Scheduler;
  layout: Pick<Layout, 'mode'>;
  /** the panel the editor and its pickers are pushed into */
  panel: Pick<Panel, 'push' | 'pop'>;
  /** open the start flow prefilled from this occurrence */
  startNow(occurrence: OccurrenceView, opener: HTMLElement | null): void;
  /** the editor is gone: saved (with the plan as it is now), removed, left, or its panel closed */
  onClosed(saved: OccurrenceView | null): void;
  weekStartsOn?: number;
}

export interface ScheduleSheetState {
  mode: 'new' | 'edit' | null;
  /** the day and time in the form (`YYYY-MM-DD`, `HH:MM`) */
  date: string | null;
  time: string | null;
  /** the pending question: which occurrences a save or a removal applies to */
  ask: 'save' | 'remove' | null;
  occurrence: string | null;
}

export interface ScheduleEditor {
  openNew(at: NewPlanAt): void;
  openEdit(occurrence: OccurrenceView): void;
  state(): ScheduleSheetState;
}

const REPEAT_WORDS: Record<Repeat, string> = { none: 'Once', daily: 'Daily', weekdays: 'Weekdays', weekly: 'Weekly' };

interface Form {
  name: string;
  date: string;
  time: string;
  length: number | null;
  planId: string | null;
  repeat: Repeat;
}

const GAP = 6;
const EDGE = 8;

/** A picker's panel under its field on desk, and a view of its own elsewhere. */
export function pickerSurface(panel: Pick<Panel, 'push' | 'pop'>, layout: Pick<Layout, 'mode'>): PickerSurface {
  let shut: (() => void) | null = null;
  return {
    open({ panel: el, field, title, focus, closed }) {
      const popover = layout.mode() === 'desk' && typeof el.showPopover === 'function';
      el.classList.toggle('is-popover', popover);
      if (!popover) {
        el.removeAttribute('popover');
        el.hidden = false;
        let open = true;
        shut = () => open && panel.pop();
        panel.push({
          id: field.id,
          title,
          body: el,
          focus,
          onBack() {
            open = false;
            closed();
          },
        });
        return;
      }
      const place = (): void => {
        const f = field.getBoundingClientRect();
        const lowest = innerHeight - EDGE - el.offsetHeight;
        // too high for the room under the field: beside the panel, so the value stays in view
        const beside = (field.closest('.shell-panel')?.getBoundingClientRect().left ?? 0) - GAP - el.offsetWidth;
        const left = f.bottom + GAP > lowest && beside >= EDGE ? beside : Math.min(f.left, innerWidth - EDGE - el.offsetWidth);
        el.style.top = `${Math.round(Math.max(EDGE, Math.min(f.bottom + GAP, lowest)))}px`;
        el.style.left = `${Math.round(Math.max(EDGE, left))}px`;
      };
      field.after(el);
      el.hidden = false;
      el.setAttribute('popover', 'auto');
      el.showPopover();
      place();
      addEventListener('resize', place);
      addEventListener('scroll', place, { capture: true, passive: true });
      const gone = (): void => {
        if (el.matches(':popover-open')) return;
        el.removeEventListener('toggle', gone);
        removeEventListener('resize', place);
        removeEventListener('scroll', place, { capture: true });
        closed();
      };
      // the browser closes it too: Esc, or a press elsewhere
      el.addEventListener('toggle', gone);
      shut = () => el.hidePopover();
      focus()?.focus({ preventScroll: true });
    },
    close() {
      const f = shut;
      shut = null;
      f?.();
    },
  };
}

export function createScheduleEditor(ctx: UIContext, deps: ScheduleEditorDeps): ScheduleEditor {
  const { scheduler } = deps;
  const { clock } = ctx.deps;
  let mode: ScheduleSheetState['mode'] = null;
  let editing: OccurrenceView | null = null;
  let ask: ScheduleSheetState['ask'] = null;
  let saved: OccurrenceView | null = null;
  /** the person chose the time: another day keeps it */
  let timeChosen = false;
  let form: Form = { name: '', date: dayKey(clock.now()), time: '09:00', length: null, planId: null, repeat: 'none' };

  // ── fields ──
  const name = h('input.field-input', { id: 'sched-name', type: 'text', maxLength: 40, autocomplete: 'off', enterkeyhint: 'done' });
  const surface = pickerSurface(deps.panel, deps.layout);
  const date = createDayPicker({
    id: 'sched-date',
    label: 'Day',
    today: () => dayKey(clock.now()),
    weekStartsOn: deps.weekStartsOn ?? localeWeekStart(typeof navigator === 'undefined' ? undefined : navigator.language),
    onChange: setDay,
    surface,
  });
  const time = createTimePicker({ id: 'sched-time', label: 'Time', onChange: (v) => ((form.time = v), (timeChosen = true)), surface });
  const quickDays = (['Today', 'Tomorrow'] as const).map((words, ahead) =>
    h('button.shortcut', {
      type: 'button',
      'data-day': words.toLowerCase(),
      onclick() {
        setDay(addDays(dayKey(clock.now()), ahead));
        ctx.announce(`${words}, ${time.field.textContent}.`);
      },
    }, words),
  );
  /** Another day: a time nobody chose, or one that is over today, moves to a likely one. */
  function setDay(day: string): void {
    const now = clock.now();
    const today = day === dayKey(now);
    if (!timeChosen) form.time = today ? nextHalfHour(now) : usualTime(ctx.deps.store.get().schedules);
    else if (today && localTime(day, form.time) <= now) form.time = nextHalfHour(now);
    form.date = day;
    showWhen();
  }
  function showWhen(): void {
    date.set(form.date);
    time.set(form.time);
    const today = dayKey(clock.now());
    quickDays.forEach((b, ahead) => b.setAttribute('aria-pressed', String(form.date === addDays(today, ahead))));
  }

  const label = (id: string, words: string) => h('span.field-label', { id }, words);
  const repeats = h('div.seg', { role: 'radiogroup', 'aria-labelledby': 'sched-repeat-label' });
  const repeatHint = h('p.field-hint', {}, 'The new repeat applies from this day on.');
  const lengths = h('div.sched-choices', { role: 'radiogroup', 'aria-labelledby': 'sched-length-label' });
  const other = h('input.field-input.sched-minutes', {
    id: 'sched-length',
    type: 'number',
    min: MIN_GOAL_MINUTES,
    max: MAX_GOAL_MINUTES,
    step: 5,
    inputmode: 'numeric',
    placeholder: 'Other',
    'aria-label': 'Another length, in minutes',
  });
  other.addEventListener('change', readLength);
  function readLength(): void {
    const v = Math.round(Number(other.value));
    if (isValidGoalMinutes(v)) form.length = v;
    renderChoices();
  }
  /** a finger's keyboard slides away; a real one moves on */
  const byTouch = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const afterName = (): void => (byTouch() ? name.blur() : date.field.focus());
  const recent = createRecentNames(name, () => ctx.deps.store.get(), afterName);
  /** Return ends a field; only *Save plan* saves (ADR 0450). */
  function onReturn(e: KeyboardEvent): void {
    if (e.key !== 'Enter' || e.isComposing || (e.target !== name && e.target !== other)) return;
    e.preventDefault();
    if (e.target === name) return afterName();
    readLength();
    if (byTouch()) other.blur();
  }
  const plans = h('div.sched-choices', { role: 'radiogroup', 'aria-labelledby': 'sched-plan-label' });
  const planRow = h('div.field', {}, label('sched-plan-label', 'Breaks'), plans);
  const error = h('p.field-error', { role: 'alert' });
  const startNow = h('button.btn', { type: 'button', 'data-act': 'start-now', onclick: () => editing && deps.startNow(editing, startNow) }, 'Start now');
  const moveOn = h('button.btn', { type: 'button', 'data-act': 'tomorrow', onclick: () => moveToTomorrow() }, 'Move to tomorrow');
  /** what a passed plan offers first; there it has *Start now*, too */
  const again = h('div.sched-again', {}, moveOn);
  const remove = h('button.btn.btn-danger', { type: 'button', 'data-act': 'remove', onclick: () => setAsk('remove') }, 'Remove');
  const more = h('div.sched-more', {}, startNow, remove);

  const body = h(
    'div.ui.sched-body',
    {},
    again,
    h(
      'form.sched-form',
      { id: 'sched-form', novalidate: true, onsubmit: (e: Event) => e.preventDefault(), onkeydown: onReturn },
      h('div.field', {}, h('label.field-label', { for: 'sched-name' }, 'What will you study?'), name, recent.el),
      h('div.sched-when', {}, h('div.sched-days', { role: 'group', 'aria-label': 'Quick days' }, ...quickDays), date.el, time.el),
      h('div.field', {}, label('sched-repeat-label', 'Repeat'), repeats, repeatHint),
      h('div.field', {}, h('div.sched-head', {}, label('sched-length-label', 'How long?'), h('span.field-hint', {}, 'You can leave this open')), h('div.sched-choices', {}, lengths, h('span.sched-other', {}, other))),
      planRow,
      error,
    ),
    more,
  );

  // ── footer: save, or the question a save or a removal asks ──
  const save = h('button.btn.btn-main', { type: 'button', 'data-act': 'save', onclick: () => onSave() }, 'Save plan');
  const cancel = h('button.btn.sched-cancel', { type: 'button', 'data-act': 'cancel', onclick: () => leave() }, 'Cancel');
  const acts = h('div.sched-acts', {}, cancel, save);
  const question = h('p.sched-question', { id: 'sched-question' });
  const onlyThis = h('button.btn', { type: 'button', 'data-act': 'only-this', onclick: () => applyScope('this') }, 'Only this one');
  const following = h('button.btn', { type: 'button', 'data-act': 'following', onclick: () => applyScope('following') }, 'This and later ones');
  const keep = h('button.btn.btn-bare', { type: 'button', 'data-act': 'keep', onclick: () => unask() }, 'Cancel');
  const asks = h('div.sched-ask', { role: 'group', 'aria-labelledby': 'sched-question' }, question, onlyThis, following, keep);
  const footer = h('div.ui', {}, acts, asks);
  footer.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || ask === null) return;
    // takes back the question, not the editor
    e.preventDefault();
    e.stopPropagation();
    unask();
  });

  function choice(words: string, checked: boolean, onPick: () => void, attrs: Record<string, unknown>, cls = '.shortcut'): HTMLButtonElement {
    return h(`button${cls}` as 'button', { type: 'button', role: 'radio', 'aria-checked': String(checked), tabindex: checked ? 0 : -1, onclick: onPick, ...attrs }, words);
  }
  /** Arrow keys move within a group and choose. */
  for (const group of [repeats, lengths, plans]) {
    group.addEventListener('keydown', (e) => {
      const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!dir) return;
      const all = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      all[(at + dir + all.length) % all.length]?.click();
    });
  }

  function renderChoices(): void {
    const group = [repeats, lengths, plans].find((g) => g.contains(document.activeElement));
    clear(repeats);
    repeats.append(...(Object.keys(REPEAT_WORDS) as Repeat[]).map((r) => choice(REPEAT_WORDS[r], form.repeat === r, () => pick({ repeat: r }), { 'data-repeat': r }, '')));
    show(repeatHint, editing !== null && editing.repeat !== 'none' && form.repeat !== editing.repeat && !editing.first);

    const preset = form.length === null || GOAL_PRESETS.includes(form.length);
    clear(lengths);
    lengths.append(
      choice('Decide later', form.length === null, () => pick({ length: null, planId: null }), { 'data-length': 'open' }),
      ...GOAL_PRESETS.map((m) => choice(String(m), form.length === m, () => pick({ length: m }), { 'data-length': m, 'aria-label': `${m} minutes` })),
    );
    // another length is in the field, so no radio is checked: the first one stays reachable
    if (!preset) lengths.querySelector('button')!.tabIndex = 0;
    other.value = preset ? '' : String(form.length);
    other.dataset.chosen = String(!preset);

    clear(plans);
    show(planRow, form.length !== null);
    if (form.length !== null) {
      const fits = recommendPlans(form.length);
      if (form.planId && !fits.some((p) => p.id === form.planId)) form.planId = null;
      plans.append(
        choice('Decide later', form.planId === null, () => pick({ planId: null }), { 'data-plan-id': 'open' }),
        ...fits.map((p) => choice(p.name, form.planId === p.id, () => pick({ planId: p.id }), { 'data-plan-id': p.id })),
      );
    }
    group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }
  function pick(change: Partial<Form>): void {
    Object.assign(form, change);
    renderChoices();
  }

  function setAsk(next: ScheduleSheetState['ask']): void {
    ask = next;
    show(asks, ask !== null);
    show(acts, ask === null);
    if (ask === null) return;
    const repeating = editing !== null && editing.repeat !== 'none';
    show(following, repeating);
    const removing = ask === 'remove';
    setText(question, !removing ? 'Change only this one, or this and all later ones?' : repeating ? 'Remove only this one, or this and all later ones?' : 'Remove this plan?');
    setText(onlyThis, removing && !repeating ? 'Remove' : 'Only this one');
    for (const b of [onlyThis, following]) b.classList.toggle('btn-danger', removing);
    ctx.changed();
    onlyThis.focus({ preventScroll: true });
  }
  function unask(): void {
    const from = ask === 'remove' ? remove : save;
    setAsk(null);
    from.focus({ preventScroll: true });
    ctx.changed();
  }

  function fail(words: string): null {
    setText(error, words);
    error.scrollIntoView?.({ block: 'nearest' });
    return null;
  }
  function readForm(): Form | null {
    form.name = name.value;
    form.date = date.value;
    form.time = time.value;
    // a length can be typed and saved before its field was left
    const typed = other.value === '' ? null : Math.round(Number(other.value));
    if (typed !== null && !isValidGoalMinutes(typed)) return fail(`Choose a length between ${MIN_GOAL_MINUTES} and ${MAX_GOAL_MINUTES} minutes, in steps of 5.`);
    if (typed !== null) form.length = typed;
    if (!isDateKey(form.date)) return fail('Choose a day.');
    if (!isTimeOfDay(form.time)) return fail('Choose a time.');
    setText(error, '');
    return form;
  }

  /** The fields that differ from the occurrence being edited. */
  function diff(f: Form, o: OccurrenceView): ScheduleEdit {
    const e: ScheduleEdit = {};
    if (f.name.trim() !== o.name) e.name = f.name;
    if (f.date !== o.date) e.date = f.date;
    if (f.time !== o.time) e.time = f.time;
    if (f.length !== o.lengthMinutes) e.lengthMinutes = f.length;
    if (f.planId !== o.planId) e.planId = f.planId;
    if (f.repeat !== o.repeat) e.repeat = f.repeat;
    return e;
  }

  const leave = (): void => void deps.panel.pop();
  /** The form's plan as it was saved: a changed one can have a new id, a repeat can start days later. */
  function savedPlan(f: Form, id: string): OccurrenceView | null {
    const { from } = viewRange('day', noonOf(f.date));
    const all = scheduler.occurrences({ from, to: viewRange('day', noonOf(addDays(f.date, 6))).to });
    const there = all.filter((o) => o.date === f.date && o.time === f.time);
    return there.find((o) => o.scheduleId === id) ?? there.at(-1) ?? all.find((o) => o.scheduleId === id && o.date >= f.date) ?? null;
  }

  function onSave(): void {
    const f = readForm();
    if (!f) return;
    if (mode === 'new') {
      const s = scheduler.add({ name: f.name, date: f.date, time: f.time, lengthMinutes: f.length, planId: f.planId, repeat: f.repeat });
      if (!s) return void fail('That plan could not be saved.');
      ctx.announce(`Planned: ${s.name}.`);
      saved = savedPlan(f, s.id);
      return leave();
    }
    if (!editing) return;
    const edit = diff(f, editing);
    if (Object.keys(edit).length === 0) return leave();
    // a one-off, or a new repeat (always from this day on), needs no question
    if (editing.repeat === 'none' || edit.repeat !== undefined) return commit(edit, 'following');
    setAsk('save');
  }

  /** A plan that passed, tomorrow at its hour; of a repeat only this one. */
  function moveToTomorrow(): void {
    setDay(addDays(dayKey(clock.now()), 1));
    const f = readForm();
    if (f && editing) commit(diff(f, editing), 'this', `Moved to tomorrow, ${time.field.textContent}.`);
  }

  function commit(edit: ScheduleEdit, s: EditScope, words = 'Plan changed.'): void {
    if (!editing) return;
    const ok = scheduler.edit({ scheduleId: editing.scheduleId, date: editing.date }, edit, s);
    if (!ok) {
      setAsk(null);
      return void fail('That change could not be saved.');
    }
    ctx.announce(words);
    saved = savedPlan(form, editing.scheduleId);
    leave();
  }

  function applyScope(s: EditScope): void {
    if (!editing) return;
    if (ask === 'remove') {
      if (scheduler.remove({ scheduleId: editing.scheduleId, date: editing.date }, s)) ctx.announce('Plan removed.');
      return leave();
    }
    const f = readForm();
    if (f) commit(diff(f, editing), s);
    else setAsk(null);
  }

  function open(title: string): void {
    name.value = form.name;
    showWhen();
    setText(error, '');
    renderChoices();
    setAsk(null);
    // a keyboard that slides over the form is not asked for: on touch the heading takes the focus
    deps.panel.push({
      id: 'plan',
      title,
      body,
      footer,
      focus: () => (mode === 'new' && !byTouch() ? name : null),
      onBack() {
        mode = null;
        editing = null;
        ask = null;
        const done = saved;
        saved = null;
        deps.onClosed(done);
      },
    });
    recent.open();
    ctx.changed();
  }

  return {
    openNew(at) {
      mode = 'new';
      editing = null;
      timeChosen = at.timeChosen ?? false;
      form = { name: '', date: at.date, time: at.time, length: null, planId: null, repeat: 'none' };
      show(more, false);
      show(again, false);
      open('Plan a session');
    },
    openEdit(o) {
      mode = 'edit';
      editing = o;
      timeChosen = true;
      form = { name: o.name, date: o.date, time: o.time, length: o.lengthMinutes, planId: o.planId, repeat: o.repeat };
      show(more, true);
      const today = dayKey(clock.now());
      const passed = o.status === 'missed' || o.status === 'dismissed';
      show(again, passed);
      (passed ? again : more).prepend(startNow);
      show(startNow, o.status === 'due' || (o.date === today && (passed || o.status === 'upcoming')));
      // a repeat that has its own plan tomorrow needs no second one
      show(moveOn, scheduler.get({ scheduleId: o.scheduleId, date: addDays(today, 1) }) === null);
      open(passed ? 'A plan that passed' : 'Your plan');
    },
    state: () => ({ mode, date: mode ? date.value : null, time: mode ? time.value : null, ask, occurrence: editing?.key ?? null }),
  };
}
