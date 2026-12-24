import { describe, expect, it } from 'vitest';
import { MINUTE_MS } from '../../core/session';
import type { SessionView } from '../session-view';
import { createSessionAnnouncer, SPOKEN } from './announce';
import { viewAt } from './testing';

/** What a screen reader hears of a session, view by view. */
function hear(...views: (SessionView | null)[]): string[] {
  const said: string[] = [];
  const announcer = createSessionAnnouncer((text) => said.push(text));
  for (const v of views) announcer.follow(v);
  return said;
}
const paused = { paused: true };

describe('session announcements', () => {
  it('says nothing for the session found on load, a start or an end (Begin and End speak for themselves)', () => {
    expect(hear(viewAt(5))).toEqual([]);
    expect(hear(null, viewAt(0), null)).toEqual([]);
  });

  it('pause and resume, in focus and in a break', () => {
    expect(hear(viewAt(5), viewAt(5, paused), viewAt(5, paused), viewAt(5))).toEqual(['Paused.', 'Resumed.']);
    expect(hear(viewAt(36), viewAt(36, paused), viewAt(36))).toEqual(['Paused.', 'Resumed.']);
  });

  it('a long pause asks once, and resuming from it is said', () => {
    const long = viewAt(5, { paused: true, longPause: true });
    expect(hear(viewAt(5), viewAt(5, paused), long, long, viewAt(5))).toEqual(['Paused.', 'Still with us? The session is paused.', 'Resumed.']);
  });

  it('a break with its length, and back to focus', () => {
    expect(hear(viewAt(34), viewAt(35.01), viewAt(40))).toEqual(['Your break has started. Focus resumes in 5 minutes.', 'Back to focus.']);
  });

  it('30, 10, 5 and 1 minutes left, each once, never while paused or in a break', () => {
    const minutes = Array.from({ length: 35 * 60 }, (_, s) => viewAt(40 + s / 60));
    expect(hear(...minutes)).toEqual(['30 minutes left', '10 minutes left', '5 minutes left', '1 minute left']);
    const late = { totalRemainingMs: 29 * MINUTE_MS };
    expect(hear(viewAt(36), viewAt(37, late))).toEqual([]);
    expect(hear(viewAt(44), viewAt(46, paused))).toEqual(['Paused.']);
  });

  it('switching to a session with less time left crosses nothing', () => {
    expect(hear(viewAt(5), viewAt(55, { id: 'b' }))).toEqual([]);
  });

  it('the words around a start and an end', () => {
    expect(SPOKEN.planted('Japanese Iris', 75)).toBe('Japanese Iris is planted. 75 minutes.');
    expect(SPOKEN.ended).toBe('Session ended.');
    expect(SPOKEN.done('Japanese Iris')).toBe('Done. Your Japanese Iris has bloomed.');
    expect(SPOKEN.done('Japanese Iris', false)).toBe('Done. Your Japanese Iris was pressed and kept.');
  });
});
