// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultState, createStore, reducer, type GardenState } from '../core/state';
import type { UIContext } from './context';
import { createTips, type Tips } from './tips';

/** Where a tip for a control in a panel stands: in the panel's flow, by its control. */
let tips: Tips | null = null;

function setup(html: string, state: Partial<GardenState> = {}, act = vi.fn()) {
  document.body.innerHTML = `<div id="ui"><div data-ui="panels"><section class="shell-panel" data-panel-id="p"><div class="shell-body">${html}</div></section></div></div>`;
  const root = document.querySelector<HTMLElement>('#ui')!;
  const store = createStore({ ...createDefaultState(0), stats: { totalMinutes: 25, completed: 1, cancelled: 0 }, ...state }, reducer);
  const ctx = {
    deps: { root, store, reducedMotion: true, controller: { retireTip: vi.fn() } },
    guest: null,
    layout: { mode: () => 'desk' },
    delay: (ms: number) => ms,
  } as unknown as UIContext;
  tips = createTips(ctx, { tipContext: () => ({}), resolve: (anchor) => root.querySelector<HTMLElement>(`[data-anchor="${anchor}"]`), act });
  root.append(tips.el);
  tips.schedule();
  vi.advanceTimersByTime(50);
  return { root, shown: () => tips!.visible(), note: () => root.querySelector<HTMLElement>('.tip[data-tip-id]') };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.matches('.shell-panel, .shell-body') ? new DOMRect(80, 60, 400, 500) : new DOMRect(100, 100, 300, 44);
  });
});
afterEach(() => {
  tips?.dispose();
  tips = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a tip in a panel', () => {
  it('stands after the field it is about, not inside its label', () => {
    const t = setup('<label class="field"><input data-anchor="task"></label><section><input data-anchor="duration"></section>');
    expect(t.shown()).toEqual(['task']);
    expect(t.note()!.previousElementSibling).toBe(t.root.querySelector('label'));
  });

  it('stands in its section, also where the panel leaves no side free', () => {
    const t = setup('<section><h3>How long?</h3><div><input data-anchor="duration"></div></section>');
    expect(t.shown()).toEqual(['duration']);
    expect(t.root.querySelector('.shell-body section')!.lastElementChild).toBe(t.note());
  });

  it('stands in its row of a list', () => {
    const t = setup('<ul><li><button data-anchor="sound">Sound</button></li><li><button>Tips</button></li></ul>');
    expect(t.shown()).toEqual(['sound']);
    expect(t.root.querySelector('li')!.lastElementChild).toBe(t.note());
  });
});

describe('a tip beside a bar', () => {
  it('waits while a panel covers its place, from the moment the panel starts to slide in', () => {
    const t = setup('');
    const panel = t.root.querySelector<HTMLElement>('.shell-panel')!;
    panel.hidden = true;
    t.root.insertAdjacentHTML('beforeend', '<nav data-ui="nav"><button data-anchor="sound">Sound</button></nav>');
    const settle = () => (tips!.schedule(), vi.advanceTimersByTime(50), t.shown());
    expect(settle()).toEqual(['sound']);
    // still outside the window, on its way to a place that covers every side of the button
    panel.getBoundingClientRect = () => new DOMRect(2000, 0, 500, 500);
    for (const [k, v] of Object.entries({ offsetLeft: 0, offsetTop: 0, offsetWidth: 500, offsetHeight: 500 })) Object.defineProperty(panel, k, { value: v });
    panel.hidden = false;
    expect(settle()).toEqual([]);
    panel.hidden = true;
    expect(settle()).toEqual(['sound']);
  });
});

describe('a tip about the menu on a desk', () => {
  it('stands above the garden’s name, which hangs over the menu', () => {
    const t = setup('');
    t.root.querySelector<HTMLElement>('.shell-panel')!.hidden = true;
    t.root.insertAdjacentHTML(
      'beforeend',
      '<button class="shell-bar shell-name" data-ui="garden-name">Pond</button><div class="shell-top"><div data-ui="zoom"></div><nav class="shell-bar shell-nav" data-ui="nav"><button data-anchor="sound">Sound</button></nav></div>',
    );
    // the window is 1024 × 768: the menu in its corner, the name in the row above
    const [zoom, menu, name] = [new DOMRect(560, 700, 132, 44), new DOMRect(700, 700, 300, 44), new DOMRect(860, 652, 140, 44)];
    t.root.querySelector('[data-ui="zoom"]')!.getBoundingClientRect = () => zoom;
    for (const el of t.root.querySelectorAll('.shell-nav, .shell-nav button')) el.getBoundingClientRect = () => menu;
    t.root.querySelector('.shell-name')!.getBoundingClientRect = () => name;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(280);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
    tips!.schedule();
    vi.advanceTimersByTime(50);
    expect(t.shown()).toEqual(['sound']);
    expect(t.note()!.dataset.side).toBe('above');
    expect(t.note()!.style.translate).toMatch(/ 480px$/);
  });
});

describe('the note about choosing a spot', () => {
  it('waits while a spot stands where it would lie', () => {
    const t = setup('');
    t.root.querySelector<HTMLElement>('.shell-panel')!.hidden = true;
    t.root.insertAdjacentHTML('beforeend', '<button class="marker"></button><div data-ui="placement" data-anchor="garden"></div>');
    const [bar, spot] = [new DOMRect(20, 500, 350, 260), new DOMRect(150, 440, 44, 44)];
    const el = t.root.querySelector<HTMLElement>('[data-ui="placement"]')!;
    el.getBoundingClientRect = () => bar;
    const marker = t.root.querySelector<HTMLElement>('.marker')!;
    marker.getBoundingClientRect = () => spot;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(280);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
    const settle = () => (tips!.schedule(), vi.advanceTimersByTime(50), t.shown());
    expect(settle()).not.toContain('placement');
    marker.toggleAttribute('data-away', true);
    expect(settle()).toEqual(['placement']);
  });
});

describe('a tip that can do what it says', () => {
  const inSession = { session: { id: 's' } as GardenState['session'] };
  const settle = () => (tips!.schedule(), vi.advanceTimersByTime(50));
  const beside = (act = vi.fn()) => {
    const t = setup('', inSession, act);
    t.root.querySelector<HTMLElement>('.shell-panel')!.hidden = true;
    t.root.insertAdjacentHTML('beforeend', '<nav data-ui="nav"><button data-anchor="bell">Sound</button><button>More</button></nav>');
    settle();
    return { ...t, control: t.root.querySelector<HTMLElement>('[data-anchor]')!, buttons: () => [...t.note()!.querySelectorAll('button')] };
  };

  it('has one button in its own words, between the words and the ×', () => {
    const act = vi.fn();
    const t = beside(act);
    expect(t.shown()).toEqual(['bell']);
    expect(t.buttons().map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual(['Turn it on', 'Dismiss tip: A soft bell can ring at breaks and at the end.']);
    t.buttons()[0]!.focus();
    t.buttons()[0]!.click();
    expect(act).toHaveBeenCalledExactlyOnceWith('bell');
    expect(document.activeElement).toBe(t.control);
  });

  it('Tab goes from the control through both buttons, and Shift+Tab the same way back', () => {
    const t = beside();
    const tab = (shiftKey = false) => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    const [action, x] = t.buttons();
    t.control.focus();
    tab();
    expect(document.activeElement).toBe(action);
    tab();
    expect(document.activeElement).toBe(x);
    tab(true);
    expect(document.activeElement).toBe(action);
    tab(true);
    expect(document.activeElement).toBe(t.control);
  });
});

describe('one message at a time', () => {
  it('a tip leaves while the message about opening a garden is up, and comes back after it', () => {
    const t = setup('<ul><li><button data-anchor="sound">Sound</button></li></ul>');
    const settle = () => (tips!.schedule(), vi.advanceTimersByTime(50), t.shown());
    const opening = document.createElement('div');
    opening.className = 'stage-opening';
    opening.hidden = true;
    t.root.append(opening);
    expect(settle()).toEqual(['sound']);
    opening.hidden = false;
    expect(settle()).toEqual([]);
    opening.hidden = true;
    expect(settle()).toEqual(['sound']);
  });
});
