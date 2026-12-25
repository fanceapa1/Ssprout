import { gunzip, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.ts';
import { GARDEN_RAW_MAX, GARDEN_WIRE_MAX } from './garden.ts';

const gunzipAsync = promisify(gunzip);
const gzipAsync = promisify(gzip);
const GZIP_FROM = 1024;

export const tooLarge = (): ApiError => new ApiError(413, 'payload_too_large', 'That garden is too large to keep.');

/**
 * Replaces the JSON parser in this scope: `Content-Encoding: gzip` is inflated with a hard cap on the
 * inflated size, and plain bodies are capped at the same size. Fastify does not inflate by itself.
 */
export function addGardenBodyParser(scope: FastifyInstance): void {
  const parseJson = scope.getDefaultJsonParser('error', 'error');
  const parse = (req: FastifyRequest, text: string) =>
    new Promise<unknown>((resolve, reject) => parseJson(req, text, (error, value) => (error ? reject(error) : resolve(value))));
  scope.removeContentTypeParser('application/json');
  scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: GARDEN_WIRE_MAX }, async (req: FastifyRequest, body: Buffer) => {
    const coding = String(req.headers['content-encoding'] ?? 'identity').trim().toLowerCase();
    let raw = body;
    if (coding === 'gzip') {
      try {
        raw = await gunzipAsync(body, { maxOutputLength: GARDEN_RAW_MAX });
      } catch (error) {
        if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
        throw new ApiError(400, 'bad_request', "That request couldn't be read.");
      }
    } else if (coding !== 'identity') {
      throw new ApiError(415, 'unsupported_media_type', 'Send JSON, plain or gzip.');
    }
    if (raw.length > GARDEN_RAW_MAX) throw tooLarge();
    return parse(req, raw.toString('utf8'));
  });
}

export const acceptsGzip = (req: FastifyRequest): boolean =>
  String(req.headers['accept-encoding'] ?? '')
    .split(',')
    .some((part) => /^\s*(gzip|\*)\s*(;\s*q=(?!0(\.0*)?\s*$)[0-9.]+\s*)?$/i.test(part));

/** Sends `payload` as JSON, gzipped when the client accepts it and the body is worth it. */
export async function sendJson(req: FastifyRequest, reply: FastifyReply, status: number, payload: unknown): Promise<FastifyReply> {
  const text = JSON.stringify(payload);
  reply.code(status).type('application/json; charset=utf-8').header('vary', 'Accept-Encoding');
  if (text.length >= GZIP_FROM && acceptsGzip(req)) {
    reply.header('content-encoding', 'gzip');
    return reply.send(await gzipAsync(text));
  }
  return reply.send(text);
}
