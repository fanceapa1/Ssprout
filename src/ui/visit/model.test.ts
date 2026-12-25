import { APP_NAME } from '../../core/app-name';
import { describe, expect, it } from 'vitest';
import type { ApiFailure } from '../../account/api';
import { bloomedText, finishedText, gardenIn, gardenTitle, loadProblem, plantCount } from './model';

/** The words of a visit (docs/research/accounts-ux.md §9). */

const mika = { id: 'a', displayName: 'Mika' };
const nobody = { id: 'b', displayName: null };
const refused = (code: string, extra: object = {}) => ({ kind: 'error', status: 400, message: 'raw', code, ...extra }) as ApiFailure;

describe('whose garden', () => {
  it('names the friend, or says a gardener', () => {
    expect([gardenTitle(mika), gardenIn(mika)]).toEqual(["Mika's garden", "Mika's garden"]);
    expect([gardenTitle(nobody), gardenIn(nobody)]).toEqual(["A gardener's garden", "a gardener's garden"]);
    expect([plantCount(1), plantCount(12)]).toEqual(['1 plant', '12 plants']);
  });
});

describe('a garden that does not open', () => {
  it.each([
    [refused('resting'), "Mika's garden is private right now."],
    [refused('no_such_friend'), "Mika's garden is private right now."],
    [{ kind: 'unreachable', reason: 'network' } as ApiFailure, "Can't load Mika's garden. Check your internet connection and try again."],
    [{ kind: 'outdated', side: 'client', message: 'raw' } as ApiFailure, `${APP_NAME} has been updated. Reload the page to continue.`],
    [refused('too_many_requests', { retryAfterSeconds: 61 }), 'Too many attempts. Try again in 2 minutes.'],
    [refused('too_many_requests', { retryAfterSeconds: null }), 'Too many attempts. Try again in a few minutes.'],
    [refused('unknown'), 'Something went wrong. Please try again.'],
  ])('%o', (failure, text) => expect(loadProblem(mika, failure)).toBe(text));
});

describe('the month a plant bloomed', () => {
  const now = new Date(2026, 11, 23).getTime();
  it.each([
    [new Date(2026, 11, 15), 'Bloomed in December'],
    [new Date(2026, 2, 15), 'Bloomed in March'],
    [new Date(2026, 0, 15), 'Bloomed in January'],
    [new Date(2025, 11, 15), 'Bloomed in December 2025'],
    [new Date(2027, 0, 15), 'Bloomed in January 2027'],
  ])('%s', (at, text) => expect(bloomedText(at.getTime(), now)).toBe(text));
});

it('says what became of your own seedling', () => {
  expect(finishedText('Maple', false)).toBe('Your maple has bloomed.');
  expect(finishedText('Japanese Iris', true)).toBe('Your Japanese iris went into your herbarium.');
});
