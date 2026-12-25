// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { SoundSceneryId } from '../core/soundscape';
import { createDefaultState, createStore, reducer, type Settings } from '../core/state';
import { T0 } from '../core/testing';
import type { UIContext } from './context';
import { createSoundView, createSpeaker } from './sound-mixer';

function setup() {
  const store = createStore(createDefaultState(T0), reducer);
  const controller = { updateSettings: (patch: Partial<Settings>) => void store.dispatch({ type: 'settings/update', patch }) };
  let scenery: SoundSceneryId = 'pond';
  let moved = (): void => undefined;
  const audio = { playCue: vi.fn(), unlock: vi.fn(), setMuted: vi.fn(), isMuted: () => true, getScenery: () => scenery, onSceneryChange: (fn: () => void) => ((moved = fn), () => undefined) };
  const ctx = { deps: { store, controller, audio } } as unknown as UIContext;
  const view = createSoundView(ctx);
  const button = (name: string) => [...view.el.querySelectorAll('button')].find((b) => !b.hidden && b.textContent === name)!;
  const flip = (name: string) => view.el.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${name}"]`)!;
  const slider = (name: string) => [...view.el.querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === name)!;
  return {
    view,
    speaker: createSpeaker(ctx),
    audio,
    button,
    flip,
    slider,
    drag(name: string, value: number) {
      slider(name).value = String(value);
      slider(name).dispatchEvent(new Event('input'));
    },
    names: () => [...view.el.querySelectorAll<HTMLElement>('.sound-layers .sound-layer')].filter((r) => !r.hidden).map((r) => r.querySelector('button')!.textContent),
    level: (name: string) => slider(name).nextElementSibling!.textContent,
    status: () => view.el.querySelector('[role="status"]')!.textContent,
    go: (id: SoundSceneryId) => ((scenery = id), moved()),
    settings: () => store.get().settings,
  };
}

describe('the sound view', () => {
  it('turns sound on and off inside the click, with a switch like the bell’s and no seal', () => {
    const t = setup();
    const sounds = t.flip('Garden sounds');
    const says = () => [sounds.textContent, sounds.getAttribute('aria-checked'), t.settings().muted, t.status()];
    expect(says()).toEqual(['Off', 'false', true, '']);
    expect(t.view.el.querySelector('.btn-main')).toBeNull();
    sounds.click();
    expect(says()).toEqual(['On', 'true', false, '']);
    expect(t.audio.setMuted).toHaveBeenLastCalledWith(false);
    expect(t.audio.unlock).toHaveBeenCalledOnce();
    sounds.click();
    expect(says()).toEqual(['Off', 'false', true, '']);
  });

  it('the bell has its own switch at the top: off at first, rings once when turned on, and leaves the garden’s sounds alone (ADR 0453)', () => {
    const t = setup();
    const bell = t.flip('Bell at breaks and at the end');
    expect(t.view.el.querySelector('button')).toBe(bell);
    expect(bell.getAttribute('aria-checked')).toBe('false');
    bell.click();
    expect([bell.getAttribute('aria-checked'), t.settings().bell, t.settings().muted]).toEqual(['true', true, true]);
    expect(t.audio.unlock).toHaveBeenCalledOnce();
    expect(t.audio.playCue).toHaveBeenCalledExactlyOnceWith('rest');
    expect(t.flip('Garden sounds').getAttribute('aria-checked')).toBe('false');
    bell.click();
    expect([bell.getAttribute('aria-checked'), t.settings().bell]).toEqual(['false', false]);
    expect(t.audio.playCue).toHaveBeenCalledOnce();
  });

  it('the speaker does the same in one tap and follows a change made elsewhere', () => {
    const t = setup();
    expect(t.speaker.el.getAttribute('aria-label')).toBe('Turn sound on');
    t.speaker.el.click();
    expect([t.settings().muted, t.speaker.el.getAttribute('aria-label')]).toEqual([false, 'Turn sound off']);
    t.view.render();
    t.flip('Garden sounds').click();
    t.speaker.render();
    expect(t.speaker.el.getAttribute('aria-label')).toBe('Turn sound on');
  });

  it('follows the garden first; a slider makes a mix of your own, and Follow brings neither lost', () => {
    const t = setup();
    expect(t.button('Follow the garden').getAttribute('aria-pressed')).toBe('true');
    expect(t.level('Pond water volume')).toBe('Auto');
    t.drag('Pond water volume', 88);
    expect(t.button('Follow the garden').getAttribute('aria-pressed')).toBe('false');
    expect([t.level('Pond water volume'), t.settings().muted]).toEqual(['88', true]);
    t.button('Follow the garden').click();
    t.button('Follow the garden').click();
    expect(t.level('Pond water volume')).toBe('88');
  });

  it('keeps the mix of each garden and the one for everywhere apart', () => {
    const t = setup();
    t.drag('Pond water volume', 88);
    t.button('Everywhere').click();
    expect(t.names()).toHaveLength(9);
    expect(t.view.el.querySelector<HTMLElement>('.sound-presets')!.hidden).toBe(true);
    t.drag('Café volume', 42);
    t.button('This garden').click();
    t.go('coast');
    expect(t.names()).toContain('The sea on the pebbles');
    expect(t.names()).not.toContain('Pond water');
    t.go('pond');
    expect(t.level('Pond water volume')).toBe('88');
    t.button('Everywhere').click();
    expect(t.level('Café volume')).toBe('42');
  });

  it('a name turns its sound off and on again at its level; Clear leaves silence and says so', () => {
    const t = setup();
    t.button('After dusk').click();
    expect(t.level('Crickets volume')).toBe('65');
    t.button('Crickets').click();
    expect(t.level('Crickets volume')).toBe('Off');
    t.button('Crickets').click();
    expect(t.level('Crickets volume')).toBe('65');
    t.flip('Garden sounds').click();
    t.button('Clear this mix').click();
    expect(t.status()).toBe('Every sound here is off');
  });
});
