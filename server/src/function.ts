import type { FastifyInstance } from 'fastify';
import { isIP } from 'node:net';
import { GARDEN_WIRE_MAX } from './garden.ts';

/** The API as one `fetch(request)` function, for hosts that call instead of connect (docs/systems/deploy.md › The function). */
export type FetchHandler = (request: Request) => Promise<Response>;

/** Where the client's address is read from: nowhere, or the first or the last `X-Forwarded-For` entry (ADR 0423). */
const CLIENT_ADDRESSES = ['none', 'x-forwarded-for', 'x-forwarded-for-last'] as const;
export type ClientAddress = (typeof CLIENT_ADDRESSES)[number];

export interface HandlerOptions {
  clientAddress: ClientAddress;
  /** what the nightly call runs; without it the path is an unknown route */
  upkeep?: () => Promise<unknown>;
}

export const UPKEEP_PATH = '/internal/upkeep';
/** Set by the host on its own calls; it removes the header from anyone else's. */
export const TRIGGER_HEADER = 'x-neon-trigger-invocation-id';
/** What every client is counted as when the host names no address. */
export const NO_ADDRESS = '0.0.0.0';

const NULL_BODY = new Set([101, 204, 205, 304]);
/** These describe one connection, and the length is counted again on both sides. */
const PER_CONNECTION = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'expect', 'content-length'];

export function parseClientAddress(raw: string | undefined): ClientAddress {
  const value = raw?.trim().toLowerCase() || 'none';
  const known = CLIENT_ADDRESSES.find((v) => v === value);
  if (known === undefined) throw new Error(`CLIENT_ADDRESS must be one of ${CLIENT_ADDRESSES.join(', ')}`);
  return known;
}

export function clientAddress(headers: Headers, from: ClientAddress): string {
  if (from === 'none') return NO_ADDRESS;
  const entries = (headers.get('x-forwarded-for') ?? '').split(',');
  const entry = (from === 'x-forwarded-for-last' ? entries.at(-1) : entries[0])?.trim() ?? '';
  return isIP(entry) === 0 ? NO_ADDRESS : entry;
}

/** The body's bytes as sent (gzip stays gzip), or null as soon as there are more than `max`. */
async function readBytes(request: Request, max: number): Promise<Buffer | null> {
  if (request.body === null) return Buffer.alloc(0);
  if (Number(request.headers.get('content-length') ?? 0) > max) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
}

const json = (status: number, body: object, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

async function runUpkeepCall(app: FastifyInstance, upkeep: () => Promise<unknown>): Promise<Response> {
  try {
    const deleted = await upkeep();
    app.log.info({ deleted }, 'upkeep done');
    return json(200, { ok: true });
  } catch (error) {
    app.log.error(error, 'upkeep failed');
    return json(503, { error: 'unavailable', message: 'Upkeep did not finish.' }, { 'retry-after': '600' });
  }
}

export function createHandler(app: FastifyInstance, { clientAddress: from, upkeep }: HandlerOptions): FetchHandler {
  let warned = false;
  return async (request) => {
    const url = new URL(request.url);
    if (upkeep && url.pathname === UPKEEP_PATH && request.method === 'POST' && request.headers.has(TRIGGER_HEADER)) return runUpkeepCall(app, upkeep);

    const remoteAddress = clientAddress(request.headers, from);
    if (from !== 'none' && remoteAddress === NO_ADDRESS && !warned) {
      warned = true;
      app.log.warn('no client address in X-Forwarded-For: all clients share one rate limit');
    }
    const headers = Object.fromEntries(request.headers);
    for (const name of PER_CONNECTION) delete headers[name];
    const body = await readBytes(request, GARDEN_WIRE_MAX);
    // a declared length over the limit makes Fastify answer 413 itself, after its own checks
    if (body === null) headers['content-length'] = String(GARDEN_WIRE_MAX + 1);
    const res = await app.inject({
      method: request.method as 'GET',
      url: url.pathname + url.search,
      headers,
      remoteAddress,
      ...(body !== null && body.length > 0 ? { payload: body } : {}),
    });

    const answer = new Headers();
    for (const [name, value] of Object.entries(res.headers)) {
      if (value === undefined || PER_CONNECTION.includes(name)) continue;
      for (const one of Array.isArray(value) ? value : [value]) answer.append(name, String(one));
    }
    const empty = NULL_BODY.has(res.statusCode) || request.method === 'HEAD';
    return new Response(empty ? null : new Uint8Array(res.rawPayload), { status: res.statusCode, headers: answer });
  };
}

/** Builds once per copy of the function. A build that failed is tried again on the next call. */
export function lazily(build: () => Promise<FetchHandler>, onError: (error: unknown) => void): FetchHandler {
  let ready: Promise<FetchHandler> | null = null;
  return async (request) => {
    let handler: FetchHandler;
    try {
      handler = await (ready ??= build());
    } catch (error) {
      ready = null;
      onError(error);
      return json(503, { error: 'unavailable', message: 'The garden server could not start.' }, { 'retry-after': '60' });
    }
    try {
      return await handler(request);
    } catch (error) {
      onError(error);
      return json(500, { error: 'internal', message: 'Something went wrong.' });
    }
  };
}
