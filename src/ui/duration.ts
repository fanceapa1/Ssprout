import { clampGoalMinutes, GOAL_PRESETS, GOAL_STEP_MINUTES, MAX_GOAL_MINUTES, MIN_GOAL_MINUTES } from '../core/session';
import { h, setText } from './dom';
import { spokenMinutes } from './format';

/** The total time: the number, the shortcuts 25, 50 and 90, and a slider from 10 to 180 in steps of 5. */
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
  const el = h(
    'div.duration-control',
    {},
    h('p.goal.t-total', { 'aria-hidden': 'true' }, value, h('span.goal-unit', {}, ' min')),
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
    for (const b of shortcuts) b.setAttribute('aria-pressed', String(Number(b.dataset.minutes) === goal));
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
