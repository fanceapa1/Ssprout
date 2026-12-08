import { ApiError } from '../errors.ts';
import type { NameCheck } from './names.ts';
import type { PasswordProblem } from './passwords.ts';

/** One answer for an unknown name, a wrong secret and a name that is not a valid sign-in name. */
export const badCredentials = (secret: 'password' | 'gardenKey'): ApiError =>
  new ApiError(401, 'bad_credentials', secret === 'password' ? "That name and password don't open a garden." : "That name and garden key don't open a garden.");

export const wrongSecret = (secret: 'password' | 'gardenKey'): ApiError =>
  new ApiError(401, 'bad_credentials', secret === 'password' ? "That password doesn't match." : "That garden key doesn't match.");

export const currentPasswordRequired = (): ApiError =>
  new ApiError(401, 'current_password_required', 'Enter your password to do this.');

export const notNamed = (): ApiError => new ApiError(409, 'not_named', 'Name your garden first.');

export function badUsername(reason: Exclude<NameCheck, { ok: true }>['reason']): ApiError {
  return new ApiError(
    422,
    'bad_username',
    reason === 'reserved'
      ? 'That name is kept for the garden itself. Try another.'
      : 'A sign-in name is 3 to 32 letters or numbers, with at least one letter; single dots, dashes or underscores may join them.',
  );
}

const WEAK: Record<PasswordProblem, string> = {
  short: 'A password needs eight letters or more. Three words work well.',
  long: 'A password can be at most 128 characters.',
  common: 'That password is too easy to guess. Three unrelated words work well.',
  name: 'A password needs more than your sign-in name.',
};

export const weakPassword = (problem: PasswordProblem): ApiError => new ApiError(422, 'weak_password', WEAK[problem]);
