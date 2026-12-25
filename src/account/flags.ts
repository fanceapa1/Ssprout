/**
 * Feature flags for the account layer (ADR 0408, docs/systems/accounts.md › Client).
 * `accountsBuilt` is a build-time constant: without `VITE_API_URL` the bundler drops every branch
 * behind it, and the layer is not in the bundle at all.
 */
export const accountsBuilt: boolean = typeof import.meta.env.VITE_API_URL === 'string' && import.meta.env.VITE_API_URL !== '';

/** Flip to true at release: the layer then runs without `?accounts`. */
export const ACCOUNTS_RELEASED = false;

/** Whether the layer starts on this page. The one place to change at release. */
export function accountsOn(location: { search: string }): boolean {
  return accountsBuilt && (ACCOUNTS_RELEASED || new URLSearchParams(location.search).has('accounts'));
}

const trimmed = (url: string): string => url.replace(/\/+$/, '');

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/*$/;

/** The API's origin; `?dev&api=<url>` overrides it for tests, on this machine only: a link must not send the token elsewhere. */
export function apiBase(location: { search: string }): string {
  if (!accountsBuilt) return '';
  const params = new URLSearchParams(location.search);
  const override = params.has('dev') ? params.get('api') : null;
  return trimmed((override !== null && LOOPBACK.test(override) && override) || import.meta.env.VITE_API_URL || '');
}
