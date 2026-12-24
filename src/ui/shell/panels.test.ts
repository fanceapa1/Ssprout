// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from '../dom';
import type { Layout, LayoutMode } from './layout';
import { coverOf, createPanels, type PanelDef, type PanelHost, type PanelHostOptions } from './panels';

let host: PanelHost | null = null;
afterEach(() => {
  host?.dispose();
  host = null;
});

function setup(opts: Partial<PanelHostOptions> & { mode?: LayoutMode } = {}) {
  let mode = opts.mode ?? 'desk';
  const modes = new Set<(m: LayoutMode) => void>();
  const layout: Layout = { mode: () => mode, onChange: (fn) => (modes.add(fn), () => void modes.delete(fn)), dispose: () => undefined };
  const button = (id: string) => h('button', { type: 'button', id });
  const garden = h('div', { id: 'garden' }, button('plant'));
  const name = button('name');
  const nav = h('nav', {}, button('a'), button('b'));
  const root = h('div', {}, garden, name, nav);
  document.body.replaceChildren(root);
  host = createPanels({ root, layout, garden: () => [garden, name], bars: () => [nav], ...opts });
  const add = (id: string, more: Partial<PanelDef> = {}) => {
    const calls = { mount: vi.fn((body: HTMLElement) => void body.append(button(`${id}-in`))), onOpen: vi.fn(), onClose: vi.fn() };
    return { panel: host!.add({ id, title: id.toUpperCase(), size: 'narrow', ...calls, ...more }), ...calls };
  };
  return {
    host,
    root,
    garden,
    name,
    nav,
    add,
    el: (id: string) => document.getElementById(id)!,
    setMode(m: LayoutMode) {
      mode = m;
      for (const fn of modes) fn(m);
    },
  };
}
const esc = (target: EventTarget = document.activeElement ?? document.body): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};
const view = (id: string, more = {}) => ({ id, title: `View ${id}`, body: h('div', {}, h('input', { id: `${id}-field` })), ...more });

describe('opening and closing', () => {
  it('is a labelled region that is no modal, and takes the focus to its heading', () => {
    const { host, add, el } = setup();
    const { panel } = add('a1');
    expect(panel.el.hidden).toBe(true);
    host.open('a1', { opener: el('a') });
    expect(panel.el.hidden).toBe(false);
    expect([panel.el.tagName, panel.el.getAttribute('role'), panel.el.getAttribute('aria-modal')]).toEqual(['SECTION', 'dialog', 'false']);
    expect(document.getElementById(panel.el.getAttribute('aria-labelledby')!)).toBe(panel.heading);
    expect(document.activeElement).toBe(panel.heading);
    expect(host.current()).toEqual({ id: 'a1', views: [] });
  });

  it('mounts once, on the first open', () => {
    const { host, add } = setup();
    const p = add('a1');
    expect(p.mount).not.toHaveBeenCalled();
    host.open('a1');
    host.close();
    host.open('a1');
    expect([p.mount, p.onOpen, p.onClose].map((f) => f.mock.calls.length)).toEqual([1, 2, 1]);
    expect(host.list()).toEqual([{ id: 'a1', title: 'A1', hidden: false, mounted: true }]);
  });

  it('mounts what a person opens before the garden’s first paint; only `ready` waits for it', async () => {
    let paint!: () => void;
    const { host, add } = setup({ painted: new Promise<void>((r) => (paint = r)) });
    const [first, second] = [add('a1'), add('b1')];
    expect([first.mount, second.mount].map((f) => f.mock.calls.length)).toEqual([0, 0]);
    host.open('b1', { view: 'x' });
    expect([first.mount, second.mount].map((f) => f.mock.calls.length)).toEqual([0, 1]);
    expect(second.onOpen.mock.calls).toEqual([['x']]);
    let ready = false;
    const waiting = host.ready().then(() => (ready = true));
    await new Promise((r) => setTimeout(r));
    expect(ready).toBe(false);
    paint();
    await waiting;
    // the paint mounts and opens nothing again
    expect([first.mount, second.mount, second.onOpen].map((f) => f.mock.calls.length)).toEqual([0, 1, 1]);
  });

  it('replaces the open panel: one at a time', () => {
    const { host, add, el } = setup();
    const [first, second] = [add('a1'), add('b1')];
    host.open('a1', { opener: el('a') });
    host.open('b1', { opener: el('b') });
    expect([first.panel.el.hidden, second.panel.el.hidden]).toEqual([true, false]);
    expect(first.onClose).toHaveBeenCalledTimes(1);
    host.close();
    expect(document.activeElement).toBe(el('b'));
  });

  it('toggles, and says when it changed', () => {
    const { host, add, el } = setup();
    add('a1');
    const seen = vi.fn();
    const off = host.onChange(seen);
    host.toggle('a1', el('a'));
    expect(host.current()?.id).toBe('a1');
    host.toggle('a1', el('a'));
    expect(host.current()).toBeNull();
    expect(seen).toHaveBeenCalledTimes(2);
    off();
    host.toggle('a1', el('a'));
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('cannot open a hidden panel, and hiding the open one closes it', () => {
    const { host, add } = setup();
    const { panel } = add('a1');
    host.open('a1');
    panel.setHidden(true);
    expect(host.current()).toBeNull();
    host.open('a1');
    expect(host.current()).toBeNull();
    panel.setHidden(false);
    host.open('a1');
    expect(host.current()?.id).toBe('a1');
  });

  it('removes with the cleanup, and refuses unknown and double names', () => {
    const { host, add } = setup();
    const gone = vi.fn();
    const { panel } = add('a1', { mount: () => gone });
    host.open('a1');
    expect(() => add('a1')).toThrow('exists already');
    host.remove('a1');
    expect([host.current(), host.get('a1'), panel.el.isConnected, gone.mock.calls.length]).toEqual([null, null, false, 1]);
    expect(() => host.open('a1')).toThrow('no panel "a1"');
  });
});

describe('focus', () => {
  it('returns to the opener on close', () => {
    const { host, add, el } = setup();
    add('a1');
    host.open('a1', { opener: el('a') });
    el('a1-in').focus();
    host.close();
    expect(document.activeElement).toBe(el('a'));
  });

  it('is left alone where the person has moved on, or when asked', () => {
    const { host, add, el } = setup();
    add('a1');
    host.open('a1', { opener: el('a') });
    el('plant').focus();
    host.close();
    expect(document.activeElement).toBe(el('plant'));
    host.open('a1', { opener: el('a') });
    host.close({ restoreFocus: false });
    expect(document.activeElement).not.toBe(el('a'));
  });

  it('goes back past a panel that opened this one', () => {
    const { host, add, el } = setup();
    add('a1');
    add('b1');
    host.open('a1', { opener: el('a') });
    host.open('b1', { opener: el('a1-in') });
    host.close();
    expect(document.activeElement).toBe(el('a'));
  });

  it('finds the panel after the bar that opened it in the tab order', () => {
    const { host, add, root, name, nav, el } = setup();
    const { panel } = add('a1');
    host.open('a1', { opener: el('a') });
    expect([...root.children].indexOf(panel.el.parentElement!)).toBe([...root.children].indexOf(nav) + 1);
    host.open('a1', { opener: name });
    expect(name.nextElementSibling).toBe(panel.el.parentElement);
  });
});

describe('views', () => {
  it('pushes and pops: title, body, footer, Back, focus and scroll', () => {
    const { host, add, el } = setup();
    const { panel } = add('a1');
    const [own, theirs] = [h('p', {}, 'own'), h('p', {}, 'theirs')];
    panel.setFooter(own);
    host.open('a1');
    const back = panel.el.querySelector<HTMLElement>('[data-act="back"]')!;
    expect([back.hidden, own.isConnected]).toEqual([true, true]);
    panel.body.scrollTop = 40;
    el('a1-in').focus();

    const onBack = vi.fn();
    const v = view('edit', { footer: theirs, onBack });
    panel.push(v);
    expect(panel.heading.textContent).toBe('View edit');
    expect([panel.body.hidden, v.body.isConnected, back.hidden, own.isConnected, theirs.isConnected]).toEqual([true, true, false, false, true]);
    expect(document.activeElement).toBe(panel.heading);
    expect(host.current()).toEqual({ id: 'a1', views: ['edit'] });
    // the panel's own title waits under the view
    panel.setTitle('New');
    expect(panel.heading.textContent).toBe('View edit');
    panel.body.scrollTop = 0;

    back.focus();
    back.click();
    expect([panel.heading.textContent, panel.body.hidden, v.body.isConnected, back.hidden, own.isConnected]).toEqual(['New', false, false, true, true]);
    expect(panel.body.scrollTop).toBe(40);
    expect(document.activeElement).toBe(el('a1-in'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(panel.pop()).toBe(false);
  });

  it('stacks views, and focuses what a view asks for', () => {
    const { host, add, el } = setup();
    const { panel } = add('a1');
    host.open('a1');
    const first = view('edit', { focus: () => el('edit-field') });
    panel.push(first);
    expect(document.activeElement).toBe(el('edit-field'));
    const second = view('pick');
    panel.push(second);
    expect([first.body.hidden, second.body.hidden]).toEqual([true, false]);
    expect(host.current()?.views).toEqual(['edit', 'pick']);
    panel.pop();
    expect(document.activeElement).toBe(el('edit-field'));
  });

  it('is asked for by open, and gone when the panel closes', () => {
    const { host, add } = setup();
    const onBack = vi.fn();
    const onOpen = vi.fn((v?: string) => v && host.get('a1')!.push(view(v, { onBack })));
    const { panel } = add('a1', { onOpen });
    host.open('a1', { view: 'tips' });
    expect(host.current()?.views).toEqual(['tips']);
    host.open('a1', { view: 'data' });
    expect(host.current()?.views).toEqual(['data']);
    host.open('a1');
    expect(host.current()?.views).toEqual([]);
    panel.push(view('tips', { onBack }));
    host.close();
    expect(onBack).toHaveBeenCalledTimes(3);
    host.open('a1');
    expect([panel.heading.textContent, panel.body.hidden]).toEqual(['A1', false]);
  });
});

describe('Esc', () => {
  it('pops the views one by one, closes the panel, then is anyone’s', () => {
    const { host, add, el } = setup();
    const { panel } = add('a1');
    const below = vi.fn();
    document.addEventListener('keydown', below);
    host.open('a1', { opener: el('a') });
    panel.push(view('edit'));
    panel.push(view('pick'));
    esc();
    expect(host.current()?.views).toEqual(['edit']);
    esc();
    expect(host.current()?.views).toEqual([]);
    expect(esc().defaultPrevented).toBe(true);
    expect(host.current()).toBeNull();
    expect(document.activeElement).toBe(el('a'));
    // the plant card, the placement and a visit never saw the panel's
    expect(below).not.toHaveBeenCalled();
    expect(esc().defaultPrevented).toBe(false);
    expect(below).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', below);
  });

  it('leaves it to a control inside, a tip and a dialog, and the dialog leaves the panel open', () => {
    let tip = true;
    const { host, add, root, el } = setup({ yieldEsc: () => tip });
    add('a1');
    host.open('a1');
    el('a1-in').focus();
    esc();
    expect(host.current()?.id).toBe('a1');
    tip = false;

    const dialog = h('dialog', { 'data-dialog': 'log-out' });
    root.append(dialog);
    dialog.setAttribute('open', '');
    expect(esc().defaultPrevented).toBe(false);
    expect(host.current()?.id).toBe('a1');
    dialog.removeAttribute('open');
    el('a1-in').focus();

    el('a1-in').addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    esc();
    expect(host.current()?.id).toBe('a1');
    esc();
    expect(host.current()).toBeNull();
  });

  it('closes once for a held key', () => {
    const { host, add } = setup();
    add('a1');
    host.open('a1');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, repeat: true }));
    expect(host.current()?.id).toBe('a1');
  });
});

describe('what lies under it', () => {
  it.each([
    [{ size: 'narrow' }, 'desk', false, 'none'],
    [{ size: 'start' }, 'desk', false, 'bars'],
    [{ size: 'wide' }, 'rail', true, 'none'],
    [{ size: 'start' }, 'rail', false, 'full'],
    [{ size: 'narrow' }, 'phone', false, 'page'],
    [{ size: 'narrow', phone: 'page' }, 'phone', true, 'full'],
    [{ size: 'start', phone: 'full' }, 'phone', false, 'full'],
    [{ size: 'narrow', phone: 'sheet' }, 'phone', true, 'sheet'],
  ] as const)('%o on %s, nested %s: %s', (def, mode, nested, cover) => expect(coverOf(def, mode, nested)).toBe(cover));

  it('is usable beside a panel, and inert under a phone page, whose navigation stays', () => {
    const onCover = vi.fn();
    const { host, add, garden, nav, setMode, el } = setup({ onCover });
    const { panel } = add('a1');
    const inert = () => [garden, nav].map((x) => x.hasAttribute('inert'));
    host.open('a1', { opener: el('a') });
    expect(inert()).toEqual([false, false]);
    setMode('phone');
    expect([panel.el.hidden, ...inert()]).toEqual([false, true, false]);
    panel.push(view('edit'));
    expect(inert()).toEqual([true, true]);
    expect(onCover.mock.calls).toEqual([[true]]);
    host.close();
    expect(inert()).toEqual([false, false]);
    expect(onCover.mock.calls).toEqual([[true], [false]]);
    // free again before the focus goes back into it
    expect(document.activeElement).toBe(el('a'));
  });

  it('shows through a sheet, which a press beside it closes', () => {
    const onCover = vi.fn();
    const { host, root, add, garden } = setup({ mode: 'phone', onCover });
    add('a1', { phone: 'sheet' });
    host.open('a1');
    const scrim = root.querySelector<HTMLElement>('.shell-scrim')!;
    expect([scrim.hidden, garden.hasAttribute('inert')]).toEqual([false, true]);
    scrim.click();
    expect([scrim.hidden, garden.hasAttribute('inert'), host.current()]).toEqual([true, false, null]);
    expect(onCover).not.toHaveBeenCalled();
  });

  it('does not free what someone else made inert', () => {
    const { host, add, garden } = setup({ mode: 'phone' });
    add('a1');
    garden.setAttribute('inert', '');
    host.open('a1');
    host.close();
    expect(garden.hasAttribute('inert')).toBe(true);
  });
});
