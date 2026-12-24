import { describe, expect, it } from 'vitest';
import { ICON_STROKES, iconSet, ICONS, LINE_ICONS, LINE_STROKES } from './icons';

describe('icons', () => {
  it('the page draws the line icons', () => {
    for (const name of Object.keys(LINE_STROKES) as Array<keyof typeof LINE_STROKES>) expect(ICONS[name], name).toBe(LINE_ICONS[name]);
  });

  it('every name has an icon in both sets', () => {
    const names = new Set([...Object.keys(ICON_STROKES), ...Object.keys(LINE_STROKES)]);
    for (const set of [iconSet('ink'), iconSet('line')]) {
      expect(new Set(Object.keys(set))).toEqual(names);
      for (const svg of Object.values(set)) expect(svg).toMatch(/^<svg class="[^"]*ink-icon".*aria-hidden="true".*<path d="M/);
    }
  });

  it('the old names draw line icons too', () => {
    const line = iconSet('line');
    expect(line.close).toBe(LINE_ICONS.close);
    expect(line.tick).toBe(LINE_ICONS.check);
    expect(line.soundOn).toBe(LINE_ICONS.sound);
  });
});
