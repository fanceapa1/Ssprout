import type { ApiFailure, ApiResult } from '../../account/api';
import { h, setText } from '../dom';
import { createAvatar, createMenu } from '../kit';
import { alreadyDone, failureText, moreLabel } from './model';
import type { MenuItem } from '../kit';

/** Rows of people, requests and links: kept by id, so a refresh never takes the focus or a question away. */

export interface Row<T> {
  readonly el: HTMLElement;
  update(item: T): void;
  /** its own change is on the way: kept while the list is without it, in case the change is refused */
  busy(): boolean;
}

/** Fills `list` from the items; when the focused row leaves, the next row (else `lost`) gets the focus. */
export function keyedRows<T extends { id: string }>(list: HTMLElement, make: (item: T) => Row<T>, lost: () => void): (items: readonly T[]) => void {
  const rows = new Map<string, Row<T>>();
  return (items) => {
    const before = [...list.children];
    const held = before.findIndex((el) => el.contains(document.activeElement));
    const wanted = items.map((item) => {
      const row = rows.get(item.id) ?? make(item);
      rows.set(item.id, row);
      row.update(item);
      return row.el;
    });
    for (const [id, row] of rows) {
      if (wanted.includes(row.el)) continue;
      row.el.remove();
      if (!row.busy()) rows.delete(id);
    }
    wanted.forEach((el, i) => {
      if (list.children[i] !== el) list.insertBefore(el, list.children[i] ?? null);
    });
    if (held < 0 || wanted.includes(before[held] as HTMLElement)) return;
    const next = before.slice(held + 1).find((el) => wanted.includes(el as HTMLElement)) ?? wanted[wanted.length - 1];
    const button = next?.querySelector<HTMLElement>('button:not([hidden])');
    if (button) button.focus({ preventScroll: true });
    else lost();
  };
}

/** What rows said or were asking when the dialog was last open. */
export function hushRows(list: ParentNode): void {
  for (const note of list.querySelectorAll<HTMLElement>('.friends-below > .friends-note')) setText(note, '');
  for (const ask of list.querySelectorAll('.friends-below > .kit-confirm')) ask.remove();
}

export interface RowParts {
  readonly el: HTMLElement;
  readonly actions: HTMLElement;
  /** a question or a longer answer goes below the row's line */
  readonly below: HTMLElement;
  /** a person's row has an avatar; `seed` null leaves it out */
  set(title: string, sub: string, who?: { name: string | null; seed: string }): void;
  say(text: string, wrong?: boolean): void;
  busy(): boolean;
  /** one change at a time: a refusal is said in the row */
  run<T>(call: () => Promise<ApiResult<T>>, done?: (value: T | null) => void): Promise<void>;
}

export function createRow(data: string, id: string): RowParts {
  const title = h('span.friends-name');
  const sub = h('span.friends-sub');
  const avatar = createAvatar({ size: 40 });
  avatar.el.hidden = true;
  const actions = h('div.friends-actions');
  const note = h('p.friends-note', { role: 'status' });
  const below = h('div.friends-below', {}, note);
  const el = h('li.friends-row', { [data]: id }, h('div.friends-line', {}, avatar.el, h('div.friends-text', {}, title, sub), actions), below);
  let busy = false;
  const say = (text: string, wrong = false): void => {
    note.classList.toggle('is-wrong', wrong);
    setText(note, text);
  };
  return {
    el,
    actions,
    below,
    set(t, s, who) {
      setText(title, t);
      setText(sub, s);
      sub.hidden = s === '';
      avatar.el.hidden = who === undefined;
      if (who) avatar.set(who);
    },
    say,
    busy: () => busy,
    async run(call, done) {
      if (busy) return;
      busy = true;
      say('');
      el.setAttribute('aria-busy', 'true');
      const result = await call();
      busy = false;
      el.removeAttribute('aria-busy');
      if (result.kind === 'ok') done?.(result.value);
      else if (alreadyDone(result)) done?.(null);
      else say(failureText(result as ApiFailure), true);
    },
  };
}

/** The ⋯ button with its menu. */
export function moreButton(displayName: () => string | null, items: () => MenuItem[]): { el: HTMLButtonElement; render(): void } {
  const el = h('button.btn.btn-icon.friends-more', { type: 'button' }, h('span', { 'aria-hidden': 'true' }, '⋯'));
  const render = (): void => el.setAttribute('aria-label', moreLabel(displayName()));
  render();
  createMenu(el, { label: 'More options', items });
  return { el, render };
}
