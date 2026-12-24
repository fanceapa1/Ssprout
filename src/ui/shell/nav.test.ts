// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createGardenName } from './garden-name';
import type { Layout, LayoutMode } from './layout';
import { createNav, GARDEN } from './nav';
import { createPanels, type PanelHost } from './panels';

const ICON = '<svg viewBox="0 0 24 24"></svg>';
let host: PanelHost | null = null;
afterEach(() => {
  host?.dispose();
  host = null;
});

function setup(start: LayoutMode) {
  let mode = start;
  const modes = new Set<(m: LayoutMode) => void>();
  const layout: Layout = { mode: () => mode, onChange: (fn) => (modes.add(fn), () => void modes.delete(fn)), dispose: () => undefined };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const panels = (host = createPanels({ root, layout }));
  for (const id of ['progress', 'sound', 'more', 'gardens']) panels.add({ id, title: id, size: 'narrow', mount: () => undefined });
  const nav = createNav({
    items: [
      { id: GARDEN, label: 'Garden', icon: ICON, in: ['phone'] },
      { id: 'progress', label: 'Progress', icon: ICON },
      { id: 'sound', label: 'Sound', icon: ICON, in: ['desk', 'rail'] },
      { id: 'more', label: 'More', icon: ICON },
    ],
    panels,
    layout,
  });
  const name = createGardenName({ name: 'Japanese garden', panels, panel: 'gardens', chevron: ICON });
  root.prepend(name.el, nav.el);
  const button = (id: string) => nav.el.querySelector<HTMLButtonElement>(`[data-panel="${id}"]`)!;
  return {
    panels,
    nav,
    name,
    button,
    shown: () => [...nav.el.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => b.textContent),
    current: () => [...nav.el.querySelectorAll('[aria-current]')].map((b) => [b.textContent, b.getAttribute('aria-current')]),
    setMode(m: LayoutMode) {
      mode = m;
      for (const fn of modes) fn(m);
    },
  };
}

describe('createNav', () => {
  it('offers what the layout has room for, and never a hidden panel', () => {
    const { shown, setMode, panels } = setup('desk');
    expect(shown()).toEqual(['Progress', 'Sound', 'More']);
    setMode('phone');
    expect(shown()).toEqual(['Garden', 'Progress', 'More']);
    panels.get('progress')!.setHidden(true);
    expect(shown()).toEqual(['Garden', 'More']);
  });

  it('desk: a press opens and closes; the open one is marked', () => {
    const { button, panels, current } = setup('desk');
    expect(current().filter(([t]) => t !== 'Garden')).toEqual([]);
    button('progress').click();
    expect(current()).toEqual([['Progress', 'true']]);
    button('more').click();
    expect([panels.current()?.id, current()]).toEqual(['more', [['More', 'true']]]);
    button('more').click();
    expect(panels.current()).toBeNull();
    expect(document.activeElement).toBe(button('more'));
  });

  it('phone: pages, with the garden as one of them', () => {
    const { button, panels, current } = setup('phone');
    expect(current()).toEqual([['Garden', 'page']]);
    button('more').click();
    button('more').click();
    expect([panels.current()?.id, current()]).toEqual(['more', [['More', 'page']]]);
    button(GARDEN).click();
    expect([panels.current(), current()]).toEqual([null, [['Garden', 'page']]]);
  });
});

describe('createGardenName', () => {
  it('opens its panel and says whether it is open', () => {
    const { name, panels } = setup('desk');
    expect(name.el.getAttribute('aria-expanded')).toBe('false');
    name.el.click();
    expect([panels.current()?.id, name.el.getAttribute('aria-expanded')]).toEqual(['gardens', 'true']);
    name.el.click();
    expect([panels.current(), name.el.getAttribute('aria-expanded')]).toEqual([null, 'false']);
  });

  it('is plain words without a panel', () => {
    const { name, panels } = setup('desk');
    name.setName('Mika’s garden');
    name.setPanel(null);
    name.el.click();
    expect([name.el.textContent, name.el.disabled, name.el.hasAttribute('aria-expanded'), panels.current()]).toEqual(['Mika’s garden', true, false, null]);
  });
});
