import { ApiError } from './errors.ts';

export type Fields = Record<string, unknown>;

const bad = (message: string): ApiError => new ApiError(400, 'bad_request', message);

/** A JSON object with only the `allowed` keys. A missing body reads as `{}`. */
export function readBody(body: unknown, allowed: readonly string[]): Fields {
  if (body === undefined || body === null) return {};
  if (typeof body !== 'object' || Array.isArray(body)) throw bad('The request body must be a JSON object.');
  for (const key of Object.keys(body)) if (!allowed.includes(key)) throw bad(`Unexpected field "${key.slice(0, 40)}".`);
  return body as Fields;
}

export function readString(fields: Fields, key: string, maxLength: number): string {
  const v = fields[key];
  if (typeof v !== 'string' || v === '') throw bad(`"${key}" is required.`);
  if (v.length > maxLength) throw bad(`"${key}" is too long.`);
  return v;
}

export function readOptionalString(fields: Fields, key: string, maxLength: number): string | undefined {
  return fields[key] === undefined ? undefined : readString(fields, key, maxLength);
}

export function readOptionalBoolean(fields: Fields, key: string): boolean | undefined {
  const v = fields[key];
  if (v === undefined || typeof v === 'boolean') return v;
  throw bad(`"${key}" must be true or false.`);
}

// Letters, marks, numbers, punctuation and spaces: no control, format or private-use characters.
const DEVICE_NAME = /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u;
export const DEVICE_NAME_MAX = 64;

/** A coarse device label such as "Chrome on Mac", shown only to the account's own devices. */
export function readDeviceName(fields: Fields): string {
  const raw = readString(fields, 'deviceName', 4 * DEVICE_NAME_MAX);
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (name === '' || [...name].length > DEVICE_NAME_MAX || !DEVICE_NAME.test(name)) throw bad('"deviceName" must be a short label.');
  return name;
}
