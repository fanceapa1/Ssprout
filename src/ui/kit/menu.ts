import { h, setText } from '../dom';
import { createBadge } from './avatar';

export interface MenuItem {
  /** `data-item` */
  id: string;
  label: string;
  badge?: number | '!' | null;
  danger?: boolean;
  /** a rule above it */
  separated?: boolean;
  /** the menu is closed by then; `opener` is its trigger */
  run(opener: HTMLElement): void;
}

export interface Menu {
  readonly el: HTMLElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** reads `items()` again (it also does on opening), keeping the focused item */
  render(): void;
}

let uid = 0;
const GAP = 6;
const EDGE = 8;

/**
 * A menu under its trigger, right edges aligned. `popover="auto"` where it exists: above an open
 * dialog, and Esc closes only the menu. It is placed beside its trigger in the document, so a menu
 * inside a dialog is not inert.
 */
export function createMenu(trigger: HTMLElement, opts: { label: string; header?: Node; items(): MenuItem[]; onOpen?(): void }): Menu {
  const id = `kit-menu-${++uid}`;
  const list = h('div.kit-menu-items', { role: 'menu', 'aria-label': opts.label });
  const el = h('div.slip.kit-menu', { id }, opts.header ?? null, list);
  const native = typeof el.showPopover === 'function';
  if (native) el.setAttribute('popover', 'auto');
  else el.hidden = true;
  let open = false;
  let openAtPress = false;
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', id);

  const buttons = (): HTMLButtonElement[] => [...list.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  const focusAt = (i: number): void => {
    const all = buttons();
    all[(i + all.length) % all.length]?.focus({ preventScroll: true });
  };

  function render(): void {
    const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.item : undefined;
    list.replaceChildren(
      ...opts.items().map((item) => {
        const badge = item.badge ? createBadge() : null;
        badge?.set(item.badge ?? null);
        const note = item.badge === '!' ? ', needs your attention' : item.badge ? `, ${item.badge}` : '';
        return h(
          `button.kit-menu-item${item.danger ? '.btn-danger' : ''}`,
          {
            type: 'button',
            role: 'menuitem',
            tabindex: -1,
            'data-item': item.id,
            'aria-label': note ? `${item.label}${note}` : undefined,
            'data-separated': item.separated ? 'true' : undefined,
            onclick: () => {
              close();
              item.run(trigger);
            },
          },
          h('span', {}, item.label),
          badge?.el ?? null,
        );
      }),
    );
    if (focused) (list.querySelector<HTMLElement>(`[data-item="${focused}"]`) ?? buttons()[0])?.focus({ preventScroll: true });
  }

  function place(): void {
    const t = trigger.getBoundingClientRect();
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    // from the right, so a width that changes (a font arriving) keeps the edges aligned
    const page = document.documentElement.clientWidth;
    const right = Math.max(EDGE, Math.min(page - t.right, page - EDGE - w));
    const below = t.bottom + GAP;
    const top = below + hgt > window.innerHeight - EDGE && t.top - GAP - hgt >= EDGE ? t.top - GAP - hgt : below;
    el.style.right = `${Math.round(right)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function settled(next: boolean): void {
    if (open === next) return;
    open = next;
    trigger.setAttribute('aria-expanded', String(next));
    if (next) {
      window.addEventListener('scroll', place, { capture: true, passive: true });
      window.addEventListener('resize', place);
    } else {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    }
  }

  function openMenu(): void {
    if (open || !trigger.isConnected) return;
    if (trigger.nextSibling !== el) trigger.after(el);
    opts.onOpen?.();
    render();
    if (native) el.showPopover();
    else el.hidden = false;
    settled(true);
    place();
    focusAt(0);
  }

  function close(): void {
    if (!open) return;
    const held = el.contains(document.activeElement);
    if (native) el.hidePopover();
    else el.hidden = true;
    settled(false);
    if (held) trigger.focus({ preventScroll: true });
  }

  // closed by the browser: Esc, a press elsewhere, a dialog opening
  el.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState === 'closed') settled(false);
  });
  trigger.addEventListener('pointerdown', () => (openAtPress = open));
  trigger.addEventListener('click', () => {
    if (openAtPress || open) close();
    else openMenu();
    openAtPress = false;
  });
  trigger.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown') return;
    e.preventDefault();
    openMenu();
  });
  if (!native) {
    document.addEventListener('pointerdown', (e) => {
      if (open && e.target instanceof Node && !el.contains(e.target) && !trigger.contains(e.target)) close();
    });
  }
  el.addEventListener('keydown', (e) => {
    const all = buttons();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const go: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 };
    if (e.key in go) {
      e.preventDefault();
      focusAt(go[e.key]!);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close(); // the browser's own Tab then moves on from the trigger
    }
  });
  return { el, open: openMenu, close, isOpen: () => open, render };
}

export interface TabDef {
  /** `data-tab`, `data-panel` */
  id: string;
  label: string;
  count?: number;
  panel: HTMLElement;
}

export interface Tabs {
  readonly el: HTMLElement;
  show(id: string): void;
  current(): string;
  setCount(id: string, n: number): void;
}

/** Tabs with their panels: arrows move and select (WAI-ARIA tabs, automatic activation). */
export function createTabs(opts: { label: string; tabs: TabDef[]; onShow?(id: string): void }): Tabs {
  const group = `kit-tabs-${++uid}`;
  let shown = '';
  const parts = new Map(
    opts.tabs.map((t) => {
      const count = h('span.kit-tab-count', { 'aria-hidden': 'true' });
      const tab = h(
        'button.kit-tab',
        { type: 'button', role: 'tab', id: `${group}-${t.id}`, 'data-tab': t.id, 'aria-controls': `${group}-${t.id}-panel`, onclick: () => show(t.id) },
        t.label,
        count,
      );
      const panel = h('div.kit-panel', { role: 'tabpanel', id: `${group}-${t.id}-panel`, 'data-panel': t.id, 'aria-labelledby': tab.id }, t.panel);
      return [t.id, { tab, panel, count, label: t.label }] as const;
    }),
  );
  const ids = opts.tabs.map((t) => t.id);

  function show(id: string): void {
    if (!parts.has(id)) return;
    const changed = shown !== id;
    shown = id;
    for (const [key, p] of parts) {
      p.tab.setAttribute('aria-selected', String(key === id));
      p.tab.tabIndex = key === id ? 0 : -1;
      p.panel.hidden = key !== id;
    }
    if (changed) opts.onShow?.(id);
  }
  function setCount(id: string, n: number): void {
    const p = parts.get(id);
    if (!p) return;
    setText(p.count, n > 0 ? String(n) : '');
    if (n > 0) p.tab.setAttribute('aria-label', `${p.label}, ${n}`);
    else p.tab.removeAttribute('aria-label');
  }
  const list = h('div.seg.kit-tablist', { role: 'tablist', 'aria-label': opts.label }, ...[...parts.values()].map((p) => p.tab));
  list.addEventListener('keydown', (e) => {
    const at = ids.indexOf(shown);
    const go: Record<string, number> = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: ids.length - 1 };
    if (!(e.key in go)) return;
    e.preventDefault();
    const id = ids[(go[e.key]! + ids.length) % ids.length]!;
    show(id);
    parts.get(id)!.tab.focus({ preventScroll: true });
  });
  for (const t of opts.tabs) setCount(t.id, t.count ?? 0);
  if (ids[0]) show(ids[0]);
  return { el: h('div.kit-tabs', {}, list, ...[...parts.values()].map((p) => p.panel)), show, current: () => shown, setCount };
}
