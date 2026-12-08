/**
 * The Content-Security-Policy `<meta>` of a build that has an API URL (ADR 0407, ADR 0408). Used
 * by `vite.config.ts` only; never part of the app's bundle. A build without `VITE_API_URL` gets
 * no policy at all.
 */

/** The origin a `VITE_API_URL` names; throws a message for a value that is not an http(s) URL. */
export function apiOrigin(apiUrl: string): string {
  let url: URL;
  try {
    url = new URL(apiUrl);
  } catch {
    throw new Error(`VITE_API_URL must be an http(s) URL, got "${apiUrl}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`VITE_API_URL must be an http(s) URL, got "${apiUrl}"`);
  return url.origin;
}

export function buildCsp(apiUrl: string): string {
  const origin = apiOrigin(apiUrl);
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", origin],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}
