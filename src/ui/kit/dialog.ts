import { h, setText } from '../dom';
import type { AccountHost } from '../garden-data';
import { createSheet } from '../sheet';

/** What the kit's dialogs and toasts need of the page (the account host offers it). */
export type KitHost = Pick<AccountHost, 'ctx' | 'root' | 'addDialog'>;

export interface DialogOptions {
  /** `data-dialog` */
  name: string;
  title: string;
  /** px; a phone gives the page's width less 16 px */
  width?: number;
  /** a click beside the paper closes it (default true) */
  dismissOutside?: boolean;
  onClose?(): void;
}

export interface Dialog {
  readonly el: HTMLDialogElement;
  readonly body: HTMLElement;
  /** `opener` gets the focus back on close; without it, the element focused now */
  open(opener?: HTMLElement | null): void;
  close(): void;
  isOpen(): boolean;
  setTitle(text: string): void;
  /** the first empty field with a fine pointer, else the title (no keyboard popping up on a phone) */
  focusFirst(): void;
}

const FIELDS = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([tabindex="-1"])';

const finePointer = (): boolean => typeof matchMedia !== 'function' || matchMedia('(pointer: fine)').matches;

/** The account button that is on screen: where focus goes when the opener is gone. */
export function accountButton(root: ParentNode): HTMLElement | null {
  const all = ['.account-slip', 'button[data-anchor="account"]'].flatMap((s) => [...root.querySelectorAll<HTMLElement>(`[data-ui="account"] ${s}`)]);
  return all.find((b) => b.getClientRects().length > 0) ?? null;
}

/** One dialog, one job (docs/systems/ui.md › The account kit): a sheet with the kit's width and manners. */
export function createDialog(host: KitHost, opts: DialogOptions): Dialog {
  const sheet = createSheet(host.ctx, { name: opts.name, title: opts.title, className: 'kit-dialog' });
  const { el, body } = sheet;
  const title = el.querySelector<HTMLElement>('.title')!;
  if (opts.width) el.style.setProperty('--kit-w', `${opts.width}px`);
  // a press that began inside (selecting a field's text) and ended outside is not a click outside
  let beganInside = false;
  el.addEventListener('pointerdown', (e) => (beganInside = e.target !== el), true);
  el.addEventListener(
    'click',
    (e) => {
      if (e.target === el && (beganInside || opts.dismissOutside === false)) e.stopImmediatePropagation();
      beganInside = false;
    },
    true,
  );
  host.addDialog(el);
  el.addEventListener('close', () => {
    opts.onClose?.();
    const active = document.activeElement;
    // (the browser takes focus out of a closed dialog only at the next frame)
    if ((active === null || active === document.body || el.contains(active)) && host.ctx.openDialogs().length === 0) accountButton(host.root)?.focus({ preventScroll: true });
  });
  const focusFirst = (): void => {
    const empty = finePointer() ? [...body.querySelectorAll<HTMLInputElement>(FIELDS)].find((i) => i.value === '' && !i.closest('[hidden]')) : undefined;
    (empty ?? title).focus({ preventScroll: true });
  };
  return {
    el,
    body,
    open(opener) {
      sheet.open(opener);
      focusFirst();
    },
    close: () => sheet.close(),
    isOpen: () => el.open,
    setTitle: (text) => setText(title, text),
    focusFirst,
  };
}

export interface ConfirmOptions {
  text: string;
  yes: string;
  /** default *Cancel* */
  no?: string;
  danger?: boolean;
  /** the row leaves once this has settled */
  onYes(): Promise<void> | void;
}

/**
 * A question in place: put the returned group where it is asked. *Cancel* has the focus once it is
 * in the page; answering removes the group and gives the focus back to where it was.
 */
export function confirmRow(opts: ConfirmOptions): HTMLElement {
  const before = document.activeElement as HTMLElement | null;
  let busy = false;
  const leave = (): void => {
    const held = el.contains(document.activeElement) || document.activeElement === document.body;
    el.remove();
    if (held && before?.isConnected) before.focus({ preventScroll: true });
  };
  const no = h('button.quiet', { type: 'button', onclick: () => busy || leave() }, opts.no ?? 'Cancel');
  const yes = h(
    `button.quiet.ink${opts.danger ? '.kit-danger' : ''}`,
    {
      type: 'button',
      onclick: () => {
        if (busy) return;
        busy = true;
        yes.setAttribute('aria-disabled', 'true');
        void Promise.resolve(opts.onYes()).finally(leave);
      },
    },
    opts.yes,
  );
  const el: HTMLElement = h('div.kit-confirm', { role: 'group', 'aria-label': opts.text }, h('p', {}, opts.text), h('div.kit-actions', {}, yes, no));
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || busy) return;
    e.preventDefault();
    e.stopPropagation();
    leave();
  });
  queueMicrotask(() => no.focus({ preventScroll: true }));
  return el;
}
