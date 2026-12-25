/**
 * Serves the built function on a local port, as its host would: `npm run server:function`.
 * For tests and local use. As on Neon, client-set `X-Neon-*` headers are dropped and `X-Forwarded-For` is
 * the caller's real address; `KEEP_FORWARDED_FOR=1` lets the account specs name one per device.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import type { FetchHandler } from '../function.ts';

export function adapter(handle: FetchHandler, { keepForwardedFor = false, appendForwardedFor = false } = {}) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const headers = new Headers();
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i] as string;
      if (!/^x-neon-/i.test(name)) headers.append(name, req.rawHeaders[i + 1] as string);
    }
    const caller = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    if (appendForwardedFor) headers.append('x-forwarded-for', caller);
    else if (!keepForwardedFor || !headers.has('x-forwarded-for')) headers.set('x-forwarded-for', caller);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && (req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0);
    const init = { method: req.method ?? 'GET', headers, ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) };
    const answer = await handle(new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, init as RequestInit));
    res.statusCode = answer.status;
    answer.headers.forEach((value, name) => res.appendHeader(name, value));
    res.end(answer.body === null ? undefined : Buffer.from(await answer.arrayBuffer()));
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('../../dist/function/index.mjs', import.meta.url);
  const entry = (await import(file.href)) as { default: { fetch: FetchHandler } };
  const port = Number(process.env.PORT ?? 8787);
  createServer(adapter(entry.default.fetch, { keepForwardedFor: process.env.KEEP_FORWARDED_FOR === '1' })).listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`function on http://127.0.0.1:${port}`));
}
