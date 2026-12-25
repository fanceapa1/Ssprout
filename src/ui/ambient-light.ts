/** The UI under the garden's light: `data-tone` for the theme's colours (docs/systems/ui.md › Ambient light). */
import type { Grade } from '../ambience/timeofday';

type Light = Pick<Grade, 'tint' | 'amount' | 'sky'>;
export type Tone = 'day' | 'night';

const NIGHT_BELOW = 0.45;
const DAY_ABOVE = 0.55;

/** Relative luminance (0 to 1) of white under the light's wash. */
export function lightLuminance(g: Light): number {
  const a = Math.min(1, Math.max(0, g.amount + Math.max(0, g.sky)));
  const f = (c: number) => {
    const v = 1 - a + (a * c) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(g.tint[0]) + 0.7152 * f(g.tint[1]) + 0.0722 * f(g.tint[2]);
}

/** Between the two limits the tone stays what it was, so it cannot flicker at dusk. */
export function toneFor(luminance: number, was: Tone): Tone {
  if (luminance < NIGHT_BELOW) return 'night';
  return luminance > DAY_ABOVE ? 'day' : was;
}

export function applyUiLight(root: HTMLElement, g: Light): void {
  root.dataset.tone = toneFor(lightLuminance(g), root.dataset.tone === 'night' ? 'night' : 'day');
}
