/**
 * The UI under the garden's light: `data-tone` for the theme's colours, and `--ui-dab` / `--ui-dim`
 * for the paper slips and dabs that are left (ADRs 0121, 0440; docs/systems/ui.md › Ambient light).
 */
import type { Grade } from '../ambience/timeofday';

const WASHI = { r: 243, g: 236, b: 217 };

type Light = Pick<Grade, 'tint' | 'amount' | 'sky'>;
export type Tone = 'day' | 'night';

export interface UiLight {
  dab: { r: number; g: number; b: number };
  dim: number;
}

/** Paper multiplied by the wash near the top of the frame (where the menu and the line sit). */
export function uiLight(g: Light): UiLight {
  // a little lighter than the wash itself: a lifted patch of paper behind the ink, not a lamp
  const a = 0.72 * Math.min(0.85, Math.max(0, g.amount + Math.max(0, g.sky) * 0.6));
  const f = (c: number) => 1 - a + (a * c) / 255;
  const fr = f(g.tint[0]);
  const fg = f(g.tint[1]);
  const fb = f(g.tint[2]);
  const lum = 0.2126 * fr + 0.7152 * fg + 0.0722 * fb;
  return {
    dab: { r: Math.round(WASHI.r * fr), g: Math.round(WASHI.g * fg), b: Math.round(WASHI.b * fb) },
    // slips dim less than the painting (they are the thing being read), never below 0.8
    dim: Math.round(Math.max(0.8, Math.min(1, 0.45 + 0.55 * lum)) * 1000) / 1000,
  };
}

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
  const { dab, dim } = uiLight(g);
  root.style.setProperty('--ui-dab', `${dab.r}, ${dab.g}, ${dab.b}`);
  root.style.setProperty('--ui-dim', String(dim));
  root.dataset.tone = toneFor(lightLuminance(g), root.dataset.tone === 'night' ? 'night' : 'day');
}
