import { gunzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';

/** Test only: never imported by the app. Routes the client's `fetch` into a server `app.inject()`. */
export const TEST_API = 'http://api.test';
export const TEST_ORIGIN = 'http://127.0.0.1:5173';

export interface SeenRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
}

/** Behaves like a browser's `fetch` for gzip answers and 204/304, and records what it was sent. */
export function injectFetch(app: FastifyInstance, seen: SeenRequest[] = []): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const method = init?.method ?? 'GET';
    seen.push({ method, path: url.pathname, headers: { ...headers } });
    if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const payload = init?.body === undefined || init.body === null ? undefined : Buffer.from(await new Response(init.body).arrayBuffer());
    const res = await app.inject({
      method: method as 'GET',
      url: url.pathname + url.search,
      headers: { origin: TEST_ORIGIN, 'accept-encoding': 'gzip', ...headers },
      ...(payload === undefined ? {} : { payload }),
    });
    const out = new Headers();
    for (const [name, value] of Object.entries(res.headers)) if (value !== undefined && name !== 'content-encoding') out.set(name, String(value));
    const raw = res.headers['content-encoding'] === 'gzip' ? gunzipSync(res.rawPayload) : res.rawPayload;
    return new Response(res.statusCode === 204 || res.statusCode === 304 ? null : new Uint8Array(raw), { status: res.statusCode, headers: out });
  };
}
