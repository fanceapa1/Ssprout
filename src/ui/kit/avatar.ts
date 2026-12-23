import { createRng, hashString } from '../../core/rng';
import { fragment, h, setText } from '../dom';
import { ICONS } from '../icons';
import { deckledRoundPath } from '../paper';

/** Six quiet washes; ink reads on each at 4.5:1 or better (kit.test.ts). */
export const AVATAR_WASHES = ['#a9b77c', '#9cb0c2', '#d9ba7e', '#dba99e', '#97b9b2', '#bbadc9'] as const;

export const washFor = (seed: string): string => AVATAR_WASHES[hashString(seed) % AVATAR_WASHES.length]!;

/** The first letter or digit of a name, in capitals; null when there is none. */
export function initialOf(name: string | null): string | null {
  const first = name?.normalize('NFC').match(/[\p{L}\p{N}]\p{M}*/u)?.[0];
  return first ? first.toLocaleUpperCase('en-GB') : null;
}

/** The person icon, in the ink of the other corner tools (`icons.ts`; kept here, out of the entry chunk). */
export const PERSON =
  '<svg class="ink-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M12.1 4.2c2.3-.1 4 1.7 3.9 4-.1 2.4-1.8 4.3-4 4.3-2.2 0-3.9-1.9-3.9-4.2 0-2.3 1.7-4 4-4.1z" fill="currentColor" fill-opacity=".12"/>' +
  '<path d="M4.6 20c.4-3.5 3.3-5.3 7.4-5.3 4.2 0 7 1.8 7.5 5.2"/></svg>';

export interface Avatar {
  readonly el: HTMLElement;
  set(who: { name: string | null; seed: string | null }): void;
}

/** A person as a wash and an initial. No pictures: there is nothing to moderate. */
export function createAvatar(opts: { size?: number } = {}): Avatar {
  const size = opts.size ?? 40;
  const el = h('span.kit-avatar', { 'aria-hidden': 'true', style: { '--avatar': `${size}px` } });
  let shown = '';
  const set: Avatar['set'] = ({ name, seed }) => {
    const key = JSON.stringify([name, seed]);
    if (key === shown) return;
    shown = key;
    const wash = washFor(seed ?? '');
    const d = deckledRoundPath(createRng(`avatar-${seed ?? ''}`));
    const disc = fragment(
      `<svg viewBox="0 0 1000 1000" focusable="false"><path d="${d}" fill="${wash}"/>` +
        `<path d="${d}" fill="none" stroke="#3b352e" stroke-opacity=".22" stroke-width="26"/></svg>`,
    );
    const initial = initialOf(name);
    el.replaceChildren(disc, initial ? h('span.kit-avatar-initial', {}, initial) : fragment(ICONS.sprout));
  };
  set({ name: null, seed: null });
  return { el, set };
}

export interface Badge {
  readonly el: HTMLElement;
  set(n: number | '!' | null): void;
}

export const badgeText = (n: number | '!' | null): string => (n === null || n === 0 ? '' : n === '!' ? '!' : n > 9 ? '9+' : String(n));

/** A numeral on a small ink slip, not a red dot (ADR 0194). Say the count in the control's name. */
export function createBadge(): Badge {
  const el = h('span.kit-badge', { 'aria-hidden': 'true', hidden: true });
  return {
    el,
    set(n) {
      const text = badgeText(n);
      setText(el, text);
      el.hidden = text === '';
    },
  };
}
