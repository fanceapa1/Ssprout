/**
 * The Content-Security-Policy of a build that has an API URL (ADR 0407, ADR 0408) or is served from
 * the app's own domain (ADR 0421): a `<meta>` and the host's header. Build-time only.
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

/** `apiUrl` empty: a build without accounts, which connects to its own origin only. */
export function buildCsp(apiUrl: string): string {
  const origins = apiUrl === '' ? [] : [apiOrigin(apiUrl)];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...origins],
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
