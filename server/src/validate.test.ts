import { describe, expect, it } from 'vitest';
import { readBody, readDeviceName, readOptionalBoolean, readOptionalString, readString } from './validate.ts';

const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
};

describe('readers', () => {
  it('reads an object with known fields and a missing body as empty', () => {
    expect(readBody({ a: 1 }, ['a', 'b'])).toEqual({ a: 1 });
    expect(readBody(undefined, ['a'])).toEqual({});
  });

  it.each([['an array', []], ['a string', 'x'], ['a number', 3], ['an unknown field', { a: 1, isAdmin: true }]])('refuses %s', (_l, body) => {
    expect(err(() => readBody(body, ['a']))).toMatchObject({ status: 400, code: 'bad_request' });
  });

  it('reads strings, optional strings and booleans by type and length', () => {
    expect(readString({ s: 'moss' }, 's', 10)).toBe('moss');
    expect(readOptionalString({}, 's', 10)).toBeUndefined();
    expect(readOptionalBoolean({ b: false }, 'b')).toBe(false);
    for (const f of [{ s: 3 }, { s: '' }, { s: 'x'.repeat(11) }, {}]) expect(err(() => readString(f, 's', 10))).toMatchObject({ status: 400 });
    expect(err(() => readOptionalBoolean({ b: 'yes' }, 'b'))).toMatchObject({ status: 400 });
  });

  it('cleans a device name and refuses control characters and long labels', () => {
    expect(readDeviceName({ deviceName: '  Chrome   on\tMac ' })).toBe('Chrome on Mac');
    expect(readDeviceName({ deviceName: 'Safari · iPhone' })).toBe('Safari · iPhone');
    for (const deviceName of ['   ', 'a\u0000b', 'bidi‮trick', 'x'.repeat(65)])
      expect(err(() => readDeviceName({ deviceName }))).toMatchObject({ status: 400, code: 'bad_request' });
  });
});
