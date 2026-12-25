// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEventBus } from '../core/events';
import { faunaSeenKey } from '../core/fauna-unlocks';
import type { SceneryId } from '../core/sceneries';
import { createDefaultState, createStore, reducer } from '../core/state';
import type { UIContext } from './context';
import { createQuietLine } from './quiet-line';

function setup(faunaSeen: string[]) {
  const store = createStore({ ...createDefaultState(0), faunaSeen }, reducer);
  const bus = createEventBus();
  const recorded: string[] = [];
  // records and announces like the session controller (src/core/controller.ts › announceFauna)
  const controller = {
    announceFauna(id: string, sceneryId: SceneryId = store.get().scenery) {
      recorded.push(`${sceneryId}/${id}`);
      const prev = store.get();
      store.dispatch({ type: 'fauna/seen', id: faunaSeenKey(sceneryId, id) });
      if (store.get() === prev) return false;
      bus.emit('fauna:arrived', { id, sceneryId });
      return true;
    },
  };
  const page = { layout: 'desk', panel: null as { id: string } | null };
  const ctx = {
    deps: { store, bus, controller, root: document.body, reducedMotion: true },
    guest: null,
    layout: { mode: () => page.layout },
    panels: { onChange: () => () => {}, current: () => page.panel },
    mode: () => 'garden',
    openDialogs: () => [],
    changed: () => {},
    delay: (ms: number) => ms,
  } as unknown as UIContext;
  return { store, bus, line: createQuietLine(ctx), recorded, page };
}

describe('quiet line: fauna arrivals per garden', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a dragonfly seen in the garden is still announced at the waterfall, in its words, and recorded there', () => {
    const { store, bus, line, recorded } = setup(['dragonfly']);
    bus.emit('fauna:arrived', { id: 'dragonfly', sceneryId: 'waterfall' });
    expect(line.current()).toBe('A red dragonfly hovers over the pool.');
    expect(line.el.dataset.faunaId).toBe('dragonfly');
    expect(recorded).toEqual(['waterfall/dragonfly']);
    expect(store.get().faunaSeen).toEqual(['dragonfly', 'waterfall:dragonfly']);
    line.dispose();
  });

  it('records the garden it was seen in, not the garden on view', () => {
    const { store, bus, line } = setup([]);
    expect(store.get().scenery).toBe('japanese-garden');
    bus.emit('fauna:arrived', { id: 'wagtail', sceneryId: 'waterfall' });
    expect(store.get().faunaSeen).toEqual(['waterfall:wagtail']);
    line.dispose();
  });

  it('moves clear of a card that opened under it', () => {
    const { bus, line } = setup([]);
    document.body.append(line.el);
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 700));
    bus.emit('fauna:arrived', { id: 'dragonfly', sceneryId: 'waterfall' });
    const was = line.el.style.translate;
    vi.spyOn(line.el, 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 40, 20, 10));
    const timer = document.createElement('div');
    timer.dataset.ui = 'timer';
    vi.spyOn(timer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 60));
    document.body.append(timer);
    line.check();
    expect(line.el.style.translate).not.toBe(was);
    timer.remove();
    line.dispose();
  });

  it('waits while a page covers the garden on a phone', () => {
    const { bus, line, page } = setup([]);
    Object.assign(page, { layout: 'phone', panel: { id: 'progress' } });
    bus.emit('fauna:arrived', { id: 'dragonfly', sceneryId: 'waterfall' });
    expect(line.current()).toBeNull();
    page.panel = null;
    line.check();
    expect(line.current()).toBe('A red dragonfly hovers over the pool.');
    line.dispose();
  });

  it('waits while the message about opening a garden stands in its place', () => {
    const { bus, line, recorded } = setup([]);
    const opening = document.createElement('div');
    opening.className = 'stage-opening';
    document.body.append(opening);
    bus.emit('fauna:arrived', { id: 'dragonfly', sceneryId: 'waterfall' });
    expect([line.current(), recorded]).toEqual([null, []]);
    opening.hidden = true;
    line.check();
    expect(line.current()).toBe('A red dragonfly hovers over the pool.');
    opening.remove();
    line.dispose();
  });

  it('says nothing for creatures that are there from the start, and never records twice', () => {
    const { store, bus, line, recorded } = setup(['waterfall:dragonfly']);
    bus.emit('fauna:arrived', { id: 'dipper', sceneryId: 'waterfall' });
    expect(line.current()).toBeNull();
    bus.emit('fauna:arrived', { id: 'dragonfly', sceneryId: 'waterfall' });
    expect(line.current()).toBe('A red dragonfly hovers over the pool.');
    expect(recorded).toEqual([]);
    expect(store.get().faunaSeen).toEqual(['waterfall:dragonfly']);
    line.dispose();
  });
});
