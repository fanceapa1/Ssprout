import { APP_NAME } from '../../core/app-name';
import type { ApiFailure } from '../../account/api';
import { inSentence } from '../format';

/** The words of a visit (docs/research/accounts-ux.md §9): copy and rules, no DOM. */

export interface VisitFriend {
  id: string;
  /** null: they have no name to show */
  displayName: string | null;
}

/** "Mika's garden": the bar on a phone, the dock's section. */
export const gardenTitle = (f: VisitFriend): string => `${f.displayName ?? 'A gardener'}'s garden`;

/** The same inside a sentence. */
export const gardenIn = (f: VisitFriend): string => `${f.displayName ?? 'a gardener'}'s garden`;

export const arrivedText = (f: VisitFriend): string => `You're visiting ${gardenIn(f)}.`;
export const HOME_TEXT = "You're back in your garden.";
export const HOME_LABEL = 'Back to my garden';
export const EMPTY_TEXT = 'No plants here yet.';

export const plantCount = (n: number): string => (n === 1 ? '1 plant' : `${n} plants`);

/** Why a garden did not open, for the friend's row. Private and no longer friends are one answer. */
export function loadProblem(f: VisitFriend, failure: ApiFailure): string {
  if (failure.kind === 'unreachable') return `Can't load ${gardenIn(f)}. Check your internet connection and try again.`;
  if (failure.kind === 'outdated') return `${APP_NAME} has been updated. Reload the page to continue.`;
  if (failure.code === 'resting' || failure.code === 'no_such_friend') return `${gardenTitle(f)} is private right now.`;
  if (failure.code === 'too_many_requests') {
    const minutes = failure.retryAfterSeconds === null ? null : Math.max(1, Math.ceil(failure.retryAfterSeconds / 60));
    return `Too many attempts. Try again in ${minutes === null ? 'a few minutes' : minutes === 1 ? '1 minute' : `${minutes} minutes`}.`;
  }
  return 'Something went wrong. Please try again.';
}

/** "Bloomed in March"; with the year once a March has passed since. The snapshot knows no day. */
export function bloomedText(at: number, now: number): string {
  const then = new Date(at);
  const today = new Date(now);
  const months = (today.getFullYear() - then.getFullYear()) * 12 + today.getMonth() - then.getMonth();
  const recent = months >= 0 && months < 12;
  return `Bloomed in ${then.toLocaleDateString('en-GB', recent ? { month: 'long' } : { month: 'long', year: 'numeric' })}`;
}

/** Your own session came to its end while you were away. */
export function finishedText(plant: string, pressed: boolean): string {
  return pressed ? `Your ${inSentence(plant)} went into your herbarium.` : `Your ${inSentence(plant)} has bloomed.`;
}
