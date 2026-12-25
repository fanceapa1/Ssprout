import { fragment, h, setText } from '../dom';
import { ICONS } from '../icons';
import type { Layout, LayoutMode } from './layout';

/** Panels over the garden: one at a time, views stacked inside it (docs/systems/ui.md › The shell). */
export interface PanelDef {
  /** 'progress' | 'calendar' | 'gardens' | 'sound' | 'more' | 'sessions' | 'start' | 'visit' … */
  id: string;
  title: string;
  /** 400 · 720 · 760 px wide on desk */
  size: 'narrow' | 'wide' | 'start';
  /** desk: under the bar (default) · under the garden's name · above the timer */
  side?: 'end' | 'garden' | 'timer';
  /** page: the navigation stays (default) · full: over it · sheet: from the bottom */
  phone?: 'page' | 'full' | 'sheet';
  /** once, on the first open, painted garden or not; may return a cleanup */
  mount(body: HTMLElement, panel: Panel): void | (() => void);
  /** after every opening; `view` is what `open(id, { view })` asked for, for the panel to push */
  onOpen?(view?: string): void;
  onClose?(): void;
}

export interface PanelView {
  id: string;
  title: string;
  body: HTMLElement;
  footer?: HTMLElement;
  /** what takes the focus instead of the heading */
  focus?(): HTMLElement | null;
  /** the view is gone: Back, Esc, or the panel closed */
  onBack?(): void;
}

export interface Panel {
  readonly id: string;
  readonly el: HTMLElement;
  readonly body: HTMLElement;
  readonly heading: HTMLElement;
  setTitle(t: string): void;
  /** hidden: it cannot be opened, and closes if it is open */
  setHidden(h: boolean): void;
  setFooter(el: HTMLElement | null): void;
  push(view: PanelView): void;
  pop(): boolean;
}

export interface PanelHost {
  add(def: PanelDef): Panel;
  get(id: string): Panel | null;
  remove(id: string): void;
  /** shows the panel's first view, or asks it for `view`; replaces the open panel */
  open(id: string, o?: { opener?: HTMLElement | null; view?: string }): void;
  close(o?: { restoreFocus?: boolean }): void;
  toggle(id: string, opener?: HTMLElement): void;
  current(): { id: string; views: string[] } | null;
  list(): { id: string; title: string; hidden: boolean; mounted: boolean }[];
  onChange(fn: () => void): () => void;
  /** the garden has painted, the open panel is mounted and nothing is moving */
  ready(): Promise<void>;
  dispose(): void;
}

export interface PanelHostOptions {
  /** the UI root; panels are its children, placed after the opener's own bar for the tab order */
  root: HTMLElement;
  layout: Layout;
  /** the garden's first paint: only `ready()` waits for it, never a panel */
  painted?: Promise<unknown> | null;
  /** inert under a phone page: the garden and what stands on it */
  garden?(): HTMLElement[];
  /** inert too when the panel lies over them: the navigation */
  bars?(): HTMLElement[];
  /** the whole garden is covered, so nothing needs drawing */
  onCover?(covered: boolean): void;
  /** something above the panels takes this Esc (a tip); dialogs and menus are known already */
  yieldEsc?(): boolean;
}

/** What a panel lies over: nothing that matters, the bars, the garden, or both. */
export type PanelCover = 'none' | 'bars' | 'page' | 'full' | 'sheet';

export function coverOf(def: Pick<PanelDef, 'size' | 'phone'>, mode: LayoutMode, nested: boolean): PanelCover {
  if (mode === 'desk') return def.size === 'start' ? 'bars' : 'none';
  if (mode === 'rail') return def.size === 'start' ? 'full' : 'none';
  if (def.phone === 'sheet') return 'sheet';
  return def.phone === 'full' || nested ? 'full' : 'page';
}

/** Which edge of the sheet lies on the page, and so is torn; a page of its own and a small slip have none. */
export function tornOf(def: Pick<PanelDef, 'side' | 'phone'>, mode: LayoutMode, cover: PanelCover): 'side' | 'end' | 'up' | 'none' | 'page' {
  if (cover === 'full' || cover === 'page') return 'page';
  if (mode === 'phone') return 'up';
  if (def.side === 'timer') return mode === 'desk' ? 'none' : 'side';
  return def.side === 'garden' && mode === 'desk' ? 'end' : 'side';
}

interface Entry {
  def: PanelDef;
  panel: Panel;
  title: string;
  footer: HTMLElement | null;
  hidden: boolean;
  mounted: boolean;
  unmount: (() => void) | null;
  /** `onOpen` ran and `onClose` has not */
  opened: boolean;
  /** `scroll` and `from` belong to what the view covers */
  views: { view: PanelView; from: HTMLElement | null; scroll: number }[];
  render(): void;
}

const active = (): HTMLElement | null => {
  const el = document.activeElement;
  return el instanceof HTMLElement && el !== document.body ? el : null;
};
const usable = (el: HTMLElement | null): el is HTMLElement => !!el?.isConnected && !el.closest('[hidden], [inert]');
const focus = (el: HTMLElement): void => el.focus({ preventScroll: true });

function topLayerOpen(): boolean {
  if (document.querySelector('dialog[open]')) return true;
  return [...document.querySelectorAll('[popover="auto"]')].some((el) => {
    try {
      return el.matches(':popover-open');
    } catch {
      return false;
    }
  });
}

export function createPanels(opts: PanelHostOptions): PanelHost {
  const { root, layout } = opts;
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const scrim = h('div.shell-scrim', { hidden: true, onclick: () => close() });
  const layer = h('div.shell-panels', { 'data-ui': 'panels' }, scrim);
  root.append(layer);

  let current: Entry | null = null;
  let opener: HTMLElement | null = null;
  let covered = false;
  const painted = opts.painted?.then(() => undefined, () => undefined);

  const notify = (): void => {
    for (const fn of [...listeners]) fn();
  };

  // ── what lies under the panel ──────────────────────────────────────────────────────────
  const inert = new Set<HTMLElement>();
  function setInert(next: Set<HTMLElement>): void {
    for (const el of inert) {
      if (next.has(el)) continue;
      el.removeAttribute('inert');
      inert.delete(el);
    }
    for (const el of next) {
      // one that is inert already is held by someone else, who will free it
      if (el.hasAttribute('inert')) continue;
      el.setAttribute('inert', '');
      inert.add(el);
    }
  }

  function syncCover(): void {
    const cover = current ? coverOf(current.def, layout.mode(), current.views.length > 0) : 'none';
    if (current) Object.assign(current.panel.el.dataset, { cover, torn: tornOf(current.def, layout.mode(), cover) });
    const garden = cover === 'page' || cover === 'full' || cover === 'sheet';
    const bars = cover === 'bars' || cover === 'full' || cover === 'sheet';
    setInert(new Set([...(garden ? (opts.garden?.() ?? []) : []), ...(bars ? (opts.bars?.() ?? []) : [])]));
    scrim.hidden = cover !== 'sheet';
    const now = cover === 'page' || cover === 'full';
    if (now === covered) return;
    covered = now;
    opts.onCover?.(now);
  }

  // ── one panel ──────────────────────────────────────────────────────────────────────────
  function createEntry(def: PanelDef): Entry {
    const titleId = `panel-${def.id}-title`;
    const heading = h('h2.shell-title', { id: titleId, tabindex: -1 }, def.title);
    const back = h('button.shell-icon', { type: 'button', 'data-act': 'back', 'aria-label': 'Back', hidden: true, onclick: () => void pop(e) }, fragment(ICONS.back));
    const shut = h('button.shell-icon.shell-close', { type: 'button', 'data-act': 'close', 'aria-label': 'Close', onclick: () => close() }, fragment(ICONS.close));
    const body = h('div.shell-body');
    const foot = h('div.shell-foot', { hidden: true });
    const el = h(
      'section.shell-panel',
      {
        role: 'dialog',
        'aria-modal': 'false',
        'aria-labelledby': titleId,
        'data-panel-id': def.id,
        'data-size': def.size,
        'data-side': def.side ?? 'end',
        'data-phone': def.phone ?? 'page',
        hidden: true,
      },
      h('header.shell-head', {}, back, heading, shut),
      body,
      foot,
    );
    const panel: Panel = {
      id: def.id,
      el,
      body,
      heading,
      setTitle(t) {
        e.title = t;
        e.render();
        notify();
      },
      setHidden(hidden) {
        if (e.hidden === hidden) return;
        e.hidden = hidden;
        if (hidden && current === e) close();
        else notify();
      },
      setFooter(next) {
        e.footer = next;
        e.render();
      },
      push: (view) => push(e, view),
      pop: () => pop(e),
    };
    const e: Entry = {
      def,
      panel,
      title: def.title,
      footer: null,
      hidden: false,
      mounted: false,
      unmount: null,
      opened: false,
      views: [],
      render() {
        const top = e.views.at(-1)?.view;
        const footer = top ? (top.footer ?? null) : e.footer;
        setText(heading, top?.title ?? e.title);
        back.hidden = !top;
        body.hidden = !!top;
        for (const { view } of e.views) view.body.hidden = view !== top;
        if (foot.firstElementChild !== footer) foot.replaceChildren(...(footer ? [footer] : []));
        foot.hidden = !footer;
        if (top) el.dataset.view = top.id;
        else delete el.dataset.view;
      },
    };
    return e;
  }

  const shownBody = (e: Entry): HTMLElement => e.views.at(-1)?.view.body ?? e.panel.body;
  /** the panel may move the focus: it holds it, or nothing does */
  const mayFocus = (e: Entry): boolean => {
    const at = active();
    return current === e && (!at || e.panel.el.contains(at));
  };

  function push(e: Entry, view: PanelView): void {
    const at = active();
    const take = mayFocus(e);
    e.views.push({ view, from: at && e.panel.el.contains(at) ? at : null, scroll: shownBody(e).scrollTop });
    view.body.classList.add('shell-body');
    e.panel.el.querySelector(':scope > .shell-foot')!.before(view.body);
    e.render();
    syncCover();
    if (take) focus(view.focus?.() ?? e.panel.heading);
    notify();
  }

  /** the top view leaves; the caller moves the focus */
  function drop(e: Entry): Entry['views'][number] | null {
    const top = e.views.pop();
    if (!top) return null;
    top.view.body.remove();
    e.render();
    shownBody(e).scrollTop = top.scroll;
    top.view.onBack?.();
    return top;
  }

  function pop(e: Entry): boolean {
    if (!e.views.length) return false;
    const take = mayFocus(e);
    // the pressed Back button is about to hide: it no longer counts as the panel's focus
    if (take) active()?.blur();
    const top = drop(e)!;
    syncCover();
    if (take && mayFocus(e) && !active()) focus(usable(top.from) ? top.from : e.panel.heading);
    notify();
    return true;
  }

  // ── opening and closing ────────────────────────────────────────────────────────────────
  function begin(e: Entry, view?: string): void {
    if (!e.mounted) {
      e.mounted = true;
      e.unmount = e.def.mount(e.panel.body, e.panel) ?? null;
    }
    e.opened = true;
    e.def.onOpen?.(view);
  }

  function leave(e: Entry): void {
    current = null;
    while (drop(e));
    e.panel.el.hidden = true;
    if (!e.opened) return;
    e.opened = false;
    e.def.onClose?.();
  }

  /** The panel follows its opener in the tab order: after the bar that holds it. */
  function follow(from: HTMLElement | null): void {
    let at: HTMLElement | null = from;
    while (at && at.parentElement !== root) at = at.parentElement;
    if (at && at !== layer && at.nextElementSibling !== layer) at.after(layer);
  }

  function find(id: string): Entry {
    const e = entries.get(id);
    if (!e) throw new Error(`no panel "${id}"`);
    return e;
  }

  function open(id: string, o: { opener?: HTMLElement | null; view?: string } = {}): void {
    const e = find(id);
    if (e.hidden) return;
    let from = o.opener ?? active();
    const old = current;
    // opened from inside the panel it replaces: closing goes back to where that one came from
    if (!from || old?.panel.el.contains(from)) from = old ? opener : from;
    for (const x of entries.values()) x.panel.el.classList.toggle('is-swapped', !!old && old !== e && (x === old || x === e));
    if (old && old !== e) {
      leave(old);
      // its `onClose` opened one: this open wins
      if (current) leave(current);
    } else if (old) while (drop(e));
    opener = from;
    current = e;
    follow(from);
    e.panel.el.hidden = false;
    syncCover();
    focus(e.panel.heading);
    if (old !== e || o.view !== undefined || !e.opened) begin(e, o.view);
    notify();
  }

  function close(o: { restoreFocus?: boolean } = {}): void {
    const e = current;
    if (!e) return;
    const take = o.restoreFocus !== false && mayFocus(e);
    e.panel.el.classList.remove('is-swapped');
    const back = opener;
    opener = null;
    leave(e);
    // `onClose` may have opened another
    if (!current) {
      syncCover();
      if (take && usable(back)) focus(back);
    }
    notify();
  }

  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || ev.repeat || ev.isComposing || !current) return;
    if (topLayerOpen() || opts.yieldEsc?.()) return;
    ev.preventDefault();
    // the plant card, the placement and a visit listen on the document too
    ev.stopImmediatePropagation();
    if (!pop(current)) close();
  };
  document.addEventListener('keydown', onKey);
  const offLayout = layout.onChange(syncCover);

  function remove(id: string): void {
    const e = entries.get(id);
    if (!e) return;
    if (current === e) close();
    entries.delete(id);
    e.unmount?.();
    e.panel.el.remove();
    notify();
  }

  return {
    add(def) {
      if (entries.has(def.id)) throw new Error(`panel "${def.id}" exists already`);
      const e = createEntry(def);
      entries.set(def.id, e);
      layer.append(e.panel.el);
      notify();
      return e.panel;
    },
    get: (id) => entries.get(id)?.panel ?? null,
    remove,
    open,
    close,
    toggle(id, from) {
      if (current && current === entries.get(id)) close();
      else open(id, { opener: from });
    },
    current: () => (current ? { id: current.def.id, views: current.views.map((v) => v.view.id) } : null),
    list: () => [...entries.values()].map((e) => ({ id: e.def.id, title: e.title, hidden: e.hidden, mounted: e.mounted })),
    onChange: (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    async ready() {
      await painted;
      const moving = [...entries.values()].flatMap((e) => e.panel.el.getAnimations?.() ?? []);
      await Promise.allSettled(moving.map((a) => a.finished));
    },
    dispose() {
      document.removeEventListener('keydown', onKey);
      offLayout();
      listeners.clear();
      for (const id of [...entries.keys()]) remove(id);
      layer.remove();
    },
  };
}
