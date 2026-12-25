import { DEFAULT_TASK_NAME } from '../core/session';
import type { GardenState } from '../core/state';
import { h, show } from './dom';

/** The names studied or planned last, the latest first; one that differs only in case is the same. */
export function recentNames(state: Pick<GardenState, 'log' | 'schedules'>, count = 3): string[] {
  const used = [
    ...state.log.map((e) => ({ name: e.taskName, at: e.startedAt })),
    ...state.schedules.map((s) => ({ name: s.name, at: s.createdAt })),
  ].sort((a, b) => b.at - a.at);
  const names = new Map<string, string>();
  for (const { name } of used) {
    const key = name.toLowerCase();
    if (name !== DEFAULT_TASK_NAME && !names.has(key)) names.set(key, name);
    if (names.size === count) break;
  }
  return [...names.values()];
}

/** The last names under an empty name field (ADR 0450); one press fills it. */
export interface RecentNames {
  readonly el: HTMLElement;
  /** the form opened, and its field is on the page: read the names anew */
  open(): void;
}

export function createRecentNames(field: HTMLInputElement, state: () => Pick<GardenState, 'log' | 'schedules'>, onPick: () => void): RecentNames {
  const el = h('div.recent-names', { role: 'group', 'aria-label': 'Recent names', hidden: true });
  // it keeps its room, so nothing moves while typing
  const sync = (): void => void (el.dataset.away = String(field.value.trim() !== ''));
  field.addEventListener('input', sync);
  function pick(name: string): void {
    field.value = name;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    onPick();
  }
  return {
    el,
    open() {
      const names = field.value.trim() ? [] : recentNames(state());
      el.replaceChildren(...names.map((name) => h('button.btn.btn-text', { type: 'button', onclick: () => pick(name) }, name)));
      show(el, names.length > 0);
      sync();
      // one row: a name that has no room in it is left out
      const all = [...el.children] as HTMLElement[];
      const later = all.filter((b) => b.offsetTop > all[0]!.offsetTop);
      for (const b of later) b.remove();
    },
  };
}
