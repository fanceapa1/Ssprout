import { fragment, h } from '../dom';
import { ICONS } from '../icons';
import type { KitHost } from './dialog';

export interface Toast {
  text: string;
  action?: { label: string; run(): void };
  /** stays until it is closed or its action is taken */
  stay?: boolean;
}
export type Toaster = (toast: Toast) => void;

export const TOAST_MS = 6_000;

/**
 * One message at a time at the bottom of the window. It waits while a dialog is open, and its time
 * stops while it is pointed at or focused. The six seconds are for reading: `?uitime` does not
 * shorten them.
 */
export function createToaster(host: Pick<KitHost, 'ctx' | 'root'>): Toaster {
  const el = h('div.slip.kit-toast', { 'data-ui': 'toast', role: 'status', hidden: true });
  host.root.append(el);
  const queue: Toast[] = [];
  let shown: Toast | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const run = (): void => {
    stop();
    if (shown && !shown.stay && !el.hidden && !el.matches(':hover') && !el.contains(document.activeElement)) timer = setTimeout(leave, TOAST_MS);
  };
  function leave(): void {
    stop();
    shown = null;
    el.hidden = true;
    el.replaceChildren();
    next();
    // a tip may have waited for its place
    host.ctx.changed();
  }
  function next(): void {
    const covered = host.ctx.openDialogs().length > 0;
    if (shown) {
      el.hidden = covered;
      return run();
    }
    if (covered || queue.length === 0) return;
    const toast = queue.shift()!;
    shown = toast;
    el.hidden = false; // before the words, so the live region speaks them
    el.replaceChildren(
      h('p', {}, toast.text),
      toast.action
        ? h(
            'button.btn',
            {
              type: 'button',
              onclick: () => {
                leave();
                toast.action!.run();
              },
            },
            toast.action.label,
          )
        : '',
      h('button.btn.btn-icon.kit-toast-close', { type: 'button', 'aria-label': 'Dismiss', onclick: () => leave() }, fragment(ICONS.close)),
    );
    run();
    host.ctx.changed();
  }
  el.addEventListener('pointerenter', stop);
  el.addEventListener('pointerleave', run);
  el.addEventListener('focusin', stop);
  el.addEventListener('focusout', () => queueMicrotask(run));
  // `has-sheet` is the page's word for "a dialog is open" (ADR 0190)
  new MutationObserver(next).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return (toast) => {
    // a newer message replaces one that was only passing by
    if (shown && !shown.stay && !el.contains(document.activeElement)) leave();
    queue.push(toast);
    next();
  };
}
