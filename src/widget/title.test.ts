import { APP_NAME } from '../core/app-name';
import { describe, expect, it } from 'vitest';
import { titleFor } from './title';

const tl = (blockRemainingMs: number) => ({ blockRemainingMs });

describe('titleFor', () => {
  it('counts down the focus block, and marks a break', () => {
    expect(titleFor({ phase: 'focus', timeline: tl((24 * 60 + 13) * 1000) })).toBe(`24:13 · ${APP_NAME}`);
    expect(titleFor({ phase: 'break', timeline: tl((4 * 60 + 12) * 1000) })).toBe(`Break 4:12 · ${APP_NAME}`);
  });

  it('rounds up so 0:00 appears only at the very end', () => {
    expect(titleFor({ phase: 'focus', timeline: tl(59_001) })).toBe(`1:00 · ${APP_NAME}`);
    expect(titleFor({ phase: 'focus', timeline: tl(1) })).toBe(`0:01 · ${APP_NAME}`);
    expect(titleFor({ phase: 'focus', timeline: null })).toBe(`0:00 · ${APP_NAME}`);
  });

  it('shows hours for long blocks', () => {
    expect(titleFor({ phase: 'focus', timeline: tl((3600 + 5 * 60 + 9) * 1000) })).toBe(`1:05:09 · ${APP_NAME}`);
  });

  it('paused, done, due and idle', () => {
    expect(titleFor({ phase: 'paused', timeline: tl(1000) })).toBe(`Paused · ${APP_NAME}`);
    expect(titleFor({ phase: 'idle', timeline: null, done: true })).toBe(`Done · ${APP_NAME}`);
    expect(titleFor({ phase: 'idle', timeline: null, due: true })).toBe(`Time to study · ${APP_NAME}`);
    expect(titleFor({ phase: 'idle', timeline: null, due: true, done: true })).toBe(`Done · ${APP_NAME}`);
    expect(titleFor({ phase: 'idle', timeline: null })).toBe(APP_NAME);
  });

  it('a running session wins over what waits', () => {
    expect(titleFor({ phase: 'focus', timeline: tl(60_000), done: true, due: true })).toBe(`1:00 · ${APP_NAME}`);
  });

  it('uses a custom base title', () => {
    expect(titleFor({ phase: 'paused', timeline: null }, 'Garden')).toBe('Paused · Garden');
    expect(titleFor({ phase: 'idle', timeline: null }, 'Garden')).toBe('Garden');
  });
});
