import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { afterAll, vi } from 'vitest';
import { adapter } from '../dev/serve-function.ts';
import { createHandler } from '../function.ts';

/**
 * Setup file of `npm run test:function`: every `app.inject` of the server tests goes over a real HTTP
 * connection into the function handler and back, so the suite's cases hold for that entry too.
 */
interface Injected {
  method?: string;
  url: string;
  headers?: Record<string, string | undefined>;
  payload?: unknown;
  remoteAddress?: string;
}
interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

const closing: Array<() => void> = [];
afterAll(() => {
  for (const close of closing.splice(0)) close();
});

function send(port: number, method: string, path: string, headers: Record<string, string>, body: Buffer | null): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ port, host: '127.0.0.1', method, path, headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}

export const stats = { sent: 0 };

function throughFunction(app: FastifyInstance): FastifyInstance {
  const inject = app.inject.bind(app) as (o: unknown) => Promise<unknown>;
  let port: Promise<number> | null = null;
  const listen = (): Promise<number> =>
    new Promise((resolve) => {
      const handler = createHandler({ inject, log: app.log } as unknown as FastifyInstance, { clientAddress: 'x-forwarded-for' });
      const server = createServer((req, res) => void adapter(handler, { keepForwardedFor: true })(req, res).catch((error) => res.destroy(error as Error)));
      server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
      closing.push(() => server.closeAllConnections(), () => server.close());
    });
  app.inject = (async (options: Injected) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(options.headers ?? {})) if (v !== undefined) headers[k.toLowerCase()] = String(v);
    // the host overwrites this header with the client's address
    headers['x-forwarded-for'] = options.remoteAddress ?? '127.0.0.1';
    let body: Buffer | null = null;
    const { payload } = options;
    if (Buffer.isBuffer(payload)) body = payload;
    else if (typeof payload === 'string') body = Buffer.from(payload);
    else if (payload !== undefined && payload !== null) {
      body = Buffer.from(JSON.stringify(payload));
      headers['content-type'] ??= 'application/json';
    }
    if (body !== null) headers['content-length'] = String(body.length);
    stats.sent += 1;
    const res = await send(await (port ??= listen()), options.method ?? 'GET', options.url, headers, body);
    const text = res.body.toString('utf8');
    return { statusCode: res.status, headers: res.headers, rawPayload: res.body, payload: text, body: text, json: () => JSON.parse(text) };
  }) as unknown as FastifyInstance['inject'];
  return app;
}

vi.mock('../app.ts', async (original) => {
  const real = await original<typeof import('../app.ts')>();
  return { ...real, buildApp: (options: Parameters<typeof real.buildApp>[0]) => throughFunction(real.buildApp(options)) };
});
