import type { UIContext } from '../context';
import type { AccountHost } from '../garden-data';
import { createLayout } from '../shell/layout';
import { createPanels } from '../shell/panels';

/** A page for unit tests of the account UI: dialogs open without `showModal`, words are collected. */
export function fakeHost(deps: Partial<UIContext['deps']> = {}): AccountHost & { announced: string[]; imported(): void } {
  const root = document.createElement('div');
  const topEnd = document.createElement('div');
  const dataBody = document.createElement('div');
  root.append(topEnd, dataBody);
  document.body.replaceChildren(root);
  document.documentElement.classList.remove('has-sheet');
  const announced: string[] = [];
  const openers = new Map<HTMLDialogElement, HTMLElement | null>();
  const importers = new Set<() => void>();
  const all = () => [...root.querySelectorAll<HTMLDialogElement>('dialog[data-dialog]')];
  const lock = () => void document.documentElement.classList.toggle('has-sheet', all().some((d) => d.hasAttribute('open')));
  const close = (d: HTMLDialogElement): void => {
    if (!d.hasAttribute('open')) return;
    d.removeAttribute('open');
    lock();
    if (d.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    d.dispatchEvent(new Event('close'));
  };
  const ctx = {
    deps: { root, ...deps },
    announce: (t: string) => void announced.push(t),
    changed: () => undefined,
    delay: (ms: number) => ms,
    openDialogs: () => all().filter((d) => d.hasAttribute('open')).map((d) => d.dataset.dialog!),
    openDialog(d: HTMLDialogElement, opener?: HTMLElement | null) {
      openers.set(d, opener ?? (document.activeElement as HTMLElement | null));
      d.setAttribute('open', '');
      for (const other of all()) if (other !== d) close(other);
      lock();
    },
    closeDialog: close,
  } as unknown as UIContext;
  return {
    ctx,
    root,
    topEnd,
    panels: createPanels({ root, layout: createLayout(root) }),
    dataBody,
    addDialog(el) {
      root.append(el);
      el.addEventListener('close', () => {
        const opener = openers.get(el);
        openers.delete(el);
        if (opener?.isConnected && ctx.openDialogs().length === 0) opener.focus();
      });
    },
    dataRows: () => document.createElement('div'),
    onImport: (fn) => (importers.add(fn), () => void importers.delete(fn)),
    announced,
    imported: () => importers.forEach((fn) => fn()),
  };
}
