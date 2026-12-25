import { STORAGE_KEY, type StorageLike } from '../core/persistence';

/**
 * What travels from the old address to the new one, and how it is written (ADR 0421,
 * docs/systems/move.md). Pure but for the browser's own gzip.
 */
export interface Parcel {
  v: 1;
  /** the garden's document, letter for letter as the old address keeps it */
  garden: string;
  /** the other keys of `TRAVELS` that were set */
  keys: Record<string, string>;
}

/** Preferences and notes beside the garden. Paint caches, backups and unreadable leftovers stay behind. */
export const PLAIN_KEYS: readonly string[] = ['studysprout:calendar-view', 'studysprout:running', 'studysprout:local-only', 'studysprout:account-wanted'];
/** The sign-in token and friend codes: from window to window only, never in an address. */
export const SECRET_KEYS: readonly string[] = ['studysprout:account', 'studysprout:sent-codes'];
const TRAVELS = new Set([...PLAIN_KEYS, ...SECRET_KEYS]);

/** Longer addresses are refused by some browsers: such a garden goes from window to window, or as a file. */
export const ADDRESS_MAX = 500_000;

/** null: this address keeps no garden. Only reads. */
export function packParcel(storage: StorageLike, opts: { secrets: boolean }): Parcel | null {
  const garden = storage.getItem(STORAGE_KEY);
  if (garden === null) return null;
  const keys: Record<string, string> = {};
  for (const key of opts.secrets ? TRAVELS : PLAIN_KEYS) {
    const value = storage.getItem(key);
    if (value !== null) keys[key] = value;
  }
  return { v: 1, garden, keys };
}

/** A parcel from outside, checked: anything but the known shape is null, and unknown keys are left out. */
export function readParcel(raw: unknown): Parcel | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { v, garden, keys } = raw as Record<string, unknown>;
  if (v !== 1 || typeof garden !== 'string' || typeof keys !== 'object' || keys === null) return null;
  const known = Object.entries(keys).filter((e): e is [string, string] => TRAVELS.has(e[0]) && typeof e[1] === 'string');
  return { v: 1, garden, keys: Object.fromEntries(known) };
}

// ── as text, for the part of an address that never leaves the browser ─────────────────────────────

const through = async (bytes: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(by)).arrayBuffer());

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** `z` and gzip, or `p` and plain where the browser has no gzip. */
export async function parcelToText(parcel: Parcel, gzip = typeof CompressionStream === 'function'): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(parcel));
  return gzip ? `z${toBase64Url(await through(bytes, new CompressionStream('gzip')))}` : `p${toBase64Url(bytes)}`;
}

/** null for a text that is cut short, changed or not a parcel. */
export async function parcelFromText(text: string): Promise<Parcel | null> {
  try {
    const bytes = fromBase64Url(text.slice(1));
    const plain = text[0] === 'z' ? await through(bytes, new DecompressionStream('gzip')) : text[0] === 'p' ? bytes : null;
    return plain && readParcel(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain)));
  } catch {
    return null;
  }
}
