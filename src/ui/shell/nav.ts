import { fragment, h } from '../dom';
import type { Layout, LayoutMode } from './layout';
import type { PanelHost } from './panels';

export interface NavItem {
  /** a panel's id; `GARDEN` is no panel: it closes the open one */
  id: string;
  label: string;
  /** SVG markup (`ICONS`) */
  icon: string;
  /** the layouts that show it (default: all) */
  in?: readonly LayoutMode[];
}

export const GARDEN = 'garden';

export interface Nav {
  readonly el: HTMLElement;
  /** the speaker shows whether sound is on */
  setIcon(id: string, icon: string): void;
  dispose(): void;
}

/** The navigation: a bar on desk, along the bottom on a phone, a rail at the side of one on its side. */
export function createNav(opts: { items: readonly NavItem[]; panels: PanelHost; layout: Layout }): Nav {
  const { panels, layout } = opts;
  const buttons = new Map(
    opts.items.map((item) => {
      const icon = h('span.shell-nav-icon', {}, fragment(item.icon));
      const el = h('button', { type: 'button', 'data-panel': item.id, onclick: () => press(item.id, el) }, icon, h('span', {}, item.label));
      return [item.id, { el, icon, item }] as const;
    }),
  );
  const el = h('nav.shell-bar.shell-nav', { 'data-ui': 'nav', 'aria-label': 'Main' }, ...[...buttons.values()].map((b) => b.el));

  function press(id: string, button: HTMLElement): void {
    if (id === GARDEN) panels.close({ restoreFocus: false });
    // a phone's current page stays, as in any app with a bottom bar
    else if (layout.mode() === 'phone') panels.open(id, { opener: button });
    else panels.toggle(id, button);
  }

  function sync(): void {
    const mode = layout.mode();
    const open = panels.current()?.id;
    const at = open !== undefined && buttons.has(open) ? open : GARDEN;
    const hidden = new Set(panels.list().filter((p) => p.hidden).map((p) => p.id));
    for (const [id, b] of buttons) {
      b.el.hidden = hidden.has(id) || !(b.item.in?.includes(mode) ?? true);
      if (id === at) b.el.setAttribute('aria-current', mode === 'phone' ? 'page' : 'true');
      else b.el.removeAttribute('aria-current');
    }
  }
  const off = [panels.onChange(sync), layout.onChange(sync)];
  sync();

  return {
    el,
    setIcon: (id, icon) => buttons.get(id)?.icon.replaceChildren(fragment(icon)),
    dispose() {
      for (const fn of off) fn();
      el.remove();
    },
  };
}
