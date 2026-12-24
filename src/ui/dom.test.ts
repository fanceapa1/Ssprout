import { expect, it } from 'vitest';
import { keyDirection } from './dom';

it('maps the scrolling keys to a direction', () => {
  for (const key of ['ArrowDown', 'PageDown', 'End', ' ']) expect(keyDirection(key)).toBe(1);
  for (const key of ['ArrowUp', 'PageUp', 'Home']) expect(keyDirection(key)).toBe(-1);
  expect(keyDirection(' ', true)).toBe(-1);
  expect(keyDirection('Tab')).toBe(0);
});
