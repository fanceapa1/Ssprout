// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultState, createStore, reducer, type GardenState } from '../core/state';
import { T0 } from '../core/testing';
import type { UIContext } from './context';
import { offerTipFacts } from './garden-data';
import { createMore, legalLinks, type MoreParts } from './more';
import { createPanels } from './shell/panels';
import type { WidgetIntegration } from './types';

const part = (text: string) => {
  const el = document.createElement('div');
  el.textContent = text;
  return { el, refresh: vi.fn(), render: vi.fn(), reset: vi.fn() };
};

function setup(opts: { widget?: Partial<WidgetIntegration>; state?: Partial<GardenState>; gardens?: null; awake?: MoreParts['awake'] } = {}) {
  const store = createStore({ ...createDefaultState(T0), ...opts.state }, reducer);
  const controller = { updateSettings: vi.fn(), retireTip: vi.fn() };
  const notifications = { supported: true, permission: () => 'granted' as const, request: vi.fn() };
  const sceneries = [{ id: 'japanese-garden', name: 'Japanese garden', blurb: '' }];
  const ctx = { deps: { store, controller, notifications, sceneries, widget: opts.widget } } as unknown as UIContext;
  const parts = { gardens: opts.gardens === null ? null : part('cards'), sound: part('mixer'), data: part('rows'), tips: part('tips'), awake: opts.awake };
  const more = createMore(ctx, { ...parts, pressed: () => ({ id: 'pressed', title: 'Pressed flowers', body: part('book').el }) } as MoreParts);
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const panels = createPanels({ root, layout: { mode: () => 'phone', onChange: () => () => undefined, dispose: () => undefined } });
  panels.add(more.panel);
  panels.open('more');
  const row = (id: string) => root.querySelector<HTMLButtonElement>(`[data-more="${id}"]`);
  const line = (id: string) => row(id)!.querySelector('.list-line')!.textContent;
  cleanup = () => (more.dispose(), panels.dispose());
  return { root, store, controller, more, panels, parts, row, line, ids: () => [...root.querySelectorAll<HTMLElement>('[data-more]')].map((b) => b.dataset.more) };
}
let cleanup = (): void => undefined;
afterEach(() => cleanup());

describe('More', () => {
  it('lists its rows in order, the floating timer only where the browser has one', () => {
    expect(setup().ids()).toEqual(['gardens', 'sound', 'notifications', 'pressed', 'data', 'tips']);
    cleanup();
    expect(setup({ gardens: null, widget: { supported: true, isOpen: () => false } }).ids()).toEqual(['sound', 'widget', 'notifications', 'pressed', 'data', 'tips']);
  });

  it('links privacy and terms in a tab of their own', () => {
    const links = legalLinks(true) as HTMLAnchorElement[];
    expect(setup().root.querySelectorAll('.more-legal a')).toHaveLength(__LEGAL_PAGES__ ? 2 : 0);
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.target])).toEqual([['Privacy', `${import.meta.env.BASE_URL}privacy.html`, '_blank'], ['Terms', `${import.meta.env.BASE_URL}terms.html`, '_blank']]);
  });

  it('marks as phone only what the bars show elsewhere', () => {
    const t = setup();
    expect([...t.root.querySelectorAll('.more-phone [data-more]')].map((b) => (b as HTMLElement).dataset.more)).toEqual(['gardens', 'sound']);
  });

  it('says how each thing stands', () => {
    const pressed = [1, 2, 3].map((n) => ({ id: String(n) })) as unknown as GardenState['pressed'];
    const t = setup({ state: { pressed } });
    expect(['gardens', 'sound', 'notifications', 'pressed'].map(t.line)).toEqual(['Japanese garden is open', 'Off', 'Not asked yet', '3 plants you replaced']);
    t.store.dispatch({ type: 'settings/update', patch: { muted: false, notifications: 'granted' } });
    t.more.render();
    expect(['sound', 'notifications'].map(t.line)).toEqual(['On', 'On, for breaks and the end of a session']);
    t.store.dispatch({ type: 'settings/update', patch: { muted: true, bell: true } });
    t.more.render();
    expect(t.line('sound')).toBe('Only the bell');
    cleanup();
    expect(setup().line('pressed')).toBe('Plants you replace are kept here');
  });

  it('opens each row as a view with fresh contents, and goes back to the row', () => {
    const t = setup();
    for (const [id, text] of [['gardens', 'cards'], ['sound', 'mixer'], ['pressed', 'book'], ['data', 'rows'], ['tips', 'tips']] as const) {
      t.row(id)!.focus();
      t.row(id)!.click();
      expect(t.panels.current()).toEqual({ id: 'more', views: [id] });
      expect(t.root.querySelector('.shell-body:not([hidden])')!.textContent).toBe(text);
      t.root.querySelector<HTMLElement>('[data-act="back"]')!.click();
      expect(document.activeElement).toBe(t.row(id));
    }
    expect(t.parts.data.reset).toHaveBeenCalledOnce();
    expect(t.parts.tips.render).toHaveBeenCalledOnce();
  });

  it('opens at a view when asked for one', () => {
    const t = setup();
    t.panels.open('more', { view: 'data' });
    expect(t.panels.current()).toEqual({ id: 'more', views: ['data'] });
  });

  it('keeps the screen on with a switch, only where the browser can', () => {
    let on = true;
    const t = setup({ awake: { supported: true, on: () => on, set: (next) => void (on = next) } });
    expect(t.ids()).toEqual(['gardens', 'sound', 'notifications', 'awake', 'pressed', 'data', 'tips']);
    const row = t.row('awake')!;
    expect([row.getAttribute('role'), row.getAttribute('aria-checked'), t.line('awake')]).toEqual(['switch', 'true', 'During focus and breaks']);
    row.click();
    expect([on, row.getAttribute('aria-checked'), t.panels.current()!.views]).toEqual([false, 'false', []]);
    cleanup();
    expect(setup({ awake: { supported: false, on: () => true, set: () => undefined } }).row('awake')).toBeNull();
  });

  it('says that the garden lives here, until there is an account', () => {
    const t = setup();
    const lives = t.root.querySelector<HTMLElement>('.more-lives')!;
    expect([lives.textContent, lives.hidden]).toEqual(['This garden lives on this device.', false]);
    offerTipFacts(() => ({ accounts: true, signedUp: true }));
    t.more.render();
    expect(lives.hidden).toBe(true);
    offerTipFacts(() => ({}));
  });

  it('opens the floating timer at once and retires its tip', () => {
    let changed = (): void => undefined;
    let open = false;
    const widget = { supported: true, isOpen: () => open, open: vi.fn(() => void (open = true)), onChange: (fn: () => void) => ((changed = fn), () => undefined) };
    const t = setup({ widget });
    expect(t.line('widget')).toBe('A small window that stays on top of your work');
    t.row('widget')!.click();
    expect(widget.open).toHaveBeenCalledOnce();
    expect(t.controller.retireTip).toHaveBeenCalledWith('widget');
    expect([t.panels.current()!.views, t.line('widget')]).toEqual([[], 'Open now']);
    open = false;
    changed();
    expect(t.line('widget')).toBe('A small window that stays on top of your work');
  });
});
