import { clampGoalMinutes, GOAL_PRESETS, GOAL_STEP_MINUTES, MAX_GOAL_MINUTES, MIN_GOAL_MINUTES } from '../core/session';
import { fragment, h, setText } from './dom';
import { spokenMinutes } from './format';
import { LINE_ICONS } from './icons';

/** The total time: the number between minus and plus, the shortcuts 25, 50 and 90, and a slider, 10 to 180 in steps of 5. */
export interface DurationControl {
  readonly el: HTMLElement;
  value(): number;
  set(minutes: number): void;
}

export function createDurationControl(initial: number, onChange: (minutes: number, committed: boolean) => void): DurationControl {
  let goal = clampGoalMinutes(initial);
  const value = h('span.goal-value');
  const slider = h('input.slider.duration', {
    type: 'range',
    min: MIN_GOAL_MINUTES,
    max: MAX_GOAL_MINUTES,
    step: GOAL_STEP_MINUTES,
    'aria-label': 'Total time',
    'data-anchor': 'duration',
  });
  const shortcuts = GOAL_PRESETS.map((m) => h('button.shortcut', { type: 'button', 'data-minutes': m, 'aria-label': `${m} minutes`, onclick: () => set(m, true) }, String(m)));
  /** the number in words, said when minus or plus changed it */
  const said = h('span.visually-hidden', { 'aria-live': 'polite' });
  const step = (by: number, name: string, icon: string): HTMLButtonElement =>
    h('button.btn.btn-bare.btn-icon', { type: 'button', 'data-step': by, 'aria-label': name, onclick: () => nudge(by) }, fragment(icon));
  const less = step(-GOAL_STEP_MINUTES, 'Five minutes less', LINE_ICONS.minus);
  const more = step(GOAL_STEP_MINUTES, 'Five minutes more', LINE_ICONS.plus);
  const el = h(
    'div.duration-control',
    {},
    h('div.goal-row', { role: 'group', 'aria-label': 'Total time' }, less, h('p.goal.t-total', { 'aria-hidden': 'true' }, value, h('span.goal-unit', {}, ' min')), more, said),
    h('div.shortcuts', { role: 'group', 'aria-label': 'Quick picks' }, ...shortcuts),
    slider,
  );
  slider.addEventListener('input', () => set(Number(slider.value), false));
  slider.addEventListener('change', () => set(Number(slider.value), true));

  function render(): void {
    slider.value = String(goal);
    slider.setAttribute('aria-valuetext', spokenMinutes(goal));
    slider.style.setProperty('--fill', String((goal - MIN_GOAL_MINUTES) / (MAX_GOAL_MINUTES - MIN_GOAL_MINUTES)));
    setText(value, String(goal));
    // not `disabled`: that would drop the focus
    less.setAttribute('aria-disabled', String(goal <= MIN_GOAL_MINUTES));
    more.setAttribute('aria-disabled', String(goal >= MAX_GOAL_MINUTES));
    for (const b of shortcuts) b.setAttribute('aria-pressed', String(Number(b.dataset.minutes) === goal));
  }

  function nudge(by: number): void {
    const before = goal;
    if (clampGoalMinutes(goal + by) === before) return;
    set(goal + by, true);
    setText(said, spokenMinutes(goal));
  }

  function set(minutes: number, committed: boolean): void {
    const next = clampGoalMinutes(minutes);
    const changed = next !== goal;
    goal = next;
    render();
    if (changed || committed) onChange(goal, committed);
  }

  render();
  return {
    el,
    value: () => goal,
    set: (m) => {
      goal = clampGoalMinutes(m);
      render();
    },
  };
}
