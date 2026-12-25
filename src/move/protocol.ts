/**
 * How the two addresses talk (ADR 0421, docs/systems/move.md › The two ways). Every message names the one
 * origin it is for and is read only from the one origin it may come from.
 */
import type { Parcel } from './parcel';

/** The new address, opened by the old one's page: ask the window that opened this one. */
export const MOVE_HASH = '#move';
/** The new address, in the same tab: fetch the garden through the old address. */
export const MOVE_HERE_HASH = '#move=here';
/** The old address: go back at once with the garden. The word after it is the new address's own. */
export const SEND_HASH = '#send=';
/** The new address: that word, a dot and the parcel as text. */
export const GARDEN_HASH = '#garden=';
/** The old address: show the page even when everything has moved. */
export const AGAIN_HASH = '#again';

/** The addresses `receive()` answers to. */
export const ARRIVING = /^#(move$|move=here$|garden=)/;

export type Outcome =
  /** the garden is at the new address, alone or together with the one there */
  | 'moved'
  /** the person kept the garden of the new address */
  | 'kept';

export type Message = { sprout: 'ready' } | { sprout: 'garden'; parcel: Parcel | null } | { sprout: 'arrived'; outcome: Outcome };

export function readMessage(data: unknown): { sprout: string; [key: string]: unknown } | null {
  return typeof data === 'object' && data !== null && typeof (data as { sprout?: unknown }).sprout === 'string' ? (data as { sprout: string }) : null;
}

/** 128 random bits: what comes back in the address answers a question this very tab asked. */
export function newWord(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const isWord = (text: string): boolean => /^[0-9a-f]{32}$/.test(text);

/** `<word>.<text>`, or null when it does not answer `asked`. */
export function answerTo(asked: string | null, body: string): string | null {
  const dot = body.indexOf('.');
  const word = body.slice(0, Math.max(0, dot));
  return asked !== null && isWord(word) && word === asked ? body.slice(dot + 1) : null;
}
