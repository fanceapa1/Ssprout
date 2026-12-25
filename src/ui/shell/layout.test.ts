// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLayout, layoutModeFor } from './layout';

const size = (w: number, h: number): void => {
  vi.stubGlobal('innerWidth', w);
  vi.stubGlobal('innerHeight', h);
};
afterEach(() => vi.unstubAllGlobals());

describe('layoutModeFor', () => {
  it.each([
    [1440, 900, 'desk'],
    [1280, 720, 'desk'],
    [1920, 1080, 'desk'],
    [820, 1180, 'desk'],
    [720, 500, 'desk'],
    [390, 844, 'phone'],
    [360, 740, 'phone'],
    [719, 500, 'phone'],
    // an on-screen keyboard is up
    [390, 420, 'phone'],
    [559, 499, 'phone'],
    [844, 390, 'rail'],
    [667, 375, 'rail'],
    [560, 499, 'rail'],
    [1440, 499, 'rail'],
  ])('%i×%i is %s', (w, h, mode) => expect(layoutModeFor(w, h)).toBe(mode));
});

describe('mount.css', () => {
  it('changes the mount where the layout changes', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'mount.css'), 'utf8');
    const queries = [...css.matchAll(/@media ([^{]+) \{/g)].map((m) => m[1]!);
    expect(queries.slice(-2)).toEqual(['(max-width: 719.98px)', '(max-height: 499.98px) and (min-width: 560px)']);
    // the others make room on a desk; a phone never matches them, and a phone on its side is set after them
    for (const q of queries.slice(0, -2).flatMap((all) => all.split(', '))) expect(q).toMatch(/^\(min-width: 720px\) and /);
    expect([layoutModeFor(719, 900), layoutModeFor(720, 900), layoutModeFor(560, 499), layoutModeFor(560, 500), layoutModeFor(559, 499)]).toEqual(['phone', 'desk', 'rail', 'phone', 'phone']);
  });
});

describe('createLayout', () => {
  it('keeps data-layout at the window, and says so only when the mode changes', () => {
    size(390, 844);
    const root = document.createElement('div');
    const layout = createLayout(root);
    const seen = vi.fn();
    const off = layout.onChange(seen);
    expect([layout.mode(), root.dataset.layout]).toEqual(['phone', 'phone']);

    size(390, 700);
    window.dispatchEvent(new Event('resize'));
    expect(seen).not.toHaveBeenCalled();
    size(844, 390);
    window.dispatchEvent(new Event('resize'));
    expect(seen.mock.calls).toEqual([['rail']]);
    expect([layout.mode(), root.dataset.layout]).toEqual(['rail', 'rail']);

    off();
    size(1440, 900);
    window.dispatchEvent(new Event('resize'));
    expect(seen).toHaveBeenCalledTimes(1);
    layout.dispose();
    size(390, 844);
    window.dispatchEvent(new Event('resize'));
    expect(root.dataset.layout).toBe('desk');
  });
});
