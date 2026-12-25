import cors from '@fastify/cors';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { createAuth, type Auth, type AuthOptions } from './auth/context.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { ApiError, codeForStatus } from './errors.ts';
import { clientKey, enforce } from './ratelimit.ts';
import { accountRoutes, type ExportPart } from './routes/accounts.ts';
import { friendRoutes } from './routes/friends.ts';
import { gardenRoutes } from './routes/garden.ts';
import { healthRoutes } from './routes/health.ts';
import { sessionRoutes } from './routes/sessions.ts';
import { visitRoutes } from './routes/visit.ts';
import { createStorageGuard, type StorageGuard } from './storage.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    config: Config;
    auth: Auth;
    storage: StorageGuard;
    /** Sections other areas add to `GET /v1/me/export` (name → reader). */
    exportParts: Map<string, ExportPart>;
  }
}

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/;

export function isOriginAllowed(config: Config, origin: string): boolean {
  return config.allowedOrigins.includes(origin) || (!config.production && LOOPBACK.test(origin));
}

/** Request logs carry the method and route only: no ids, query, headers, client address or body. */
export function loggerOptions(config: Config, stream?: NodeJS.WritableStream): FastifyServerOptions['logger'] {
  if (config.logLevel === 'silent') return false;
  return {
    level: config.logLevel,
    ...(stream ? { stream } : {}),
    serializers: { req: (req: { method: string; routeOptions?: { url?: string } }) => ({ method: req.method, url: req.routeOptions?.url ?? '(no route)' }) },
    redact: { paths: ['req.headers', 'req.body', 'body', 'password', 'gardenKey', 'token', '*.password', '*.gardenKey', '*.token', 'err.params', 'err.detail', 'err.where', 'err.internalQuery'], censor: '[redacted]' },
  };
}

const CLIENT_MESSAGES: Record<string, string> = {
  bad_request: "That request couldn't be read.",
  payload_too_large: 'That request is too large.',
  unsupported_media_type: 'Send JSON.',
};

/** A hop count becomes "trust the nearest n proxies"; Fastify's types take no number. */
function trustProxyOption(value: Config['trustProxy']): boolean | string[] | ((address: string, hop: number) => boolean) {
  return typeof value === 'number' ? (_address, hop) => hop < value : value;
}

/** For a browser that opens an answer as a page: nothing runs, nothing frames it. */
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
};

export interface BuildOptions {
  db: Db;
  config: Config;
  auth?: AuthOptions;
  logStream?: NodeJS.WritableStream;
}

export function buildApp({ db, config, auth, logStream }: BuildOptions): FastifyInstance {
  const app = Fastify({ logger: loggerOptions(config, logStream), bodyLimit: 1_048_576, requestTimeout: 60_000, trustProxy: trustProxyOption(config.trustProxy) });
  app.decorate('db', db);
  app.decorate('config', config);
  app.decorate('auth', createAuth(config, db, auth));
  app.decorate('storage', createStorageGuard(db, config.databaseMaxMb));
  app.decorate('exportParts', new Map<string, ExportPart>());

  app.addHook('onSend', async (_req, reply) => {
    reply.headers(HEADERS);
    if (config.production) reply.header('strict-transport-security', 'max-age=31536000');
  });

  app.register(cors, {
    origin: (origin, done) => {
      if (origin === undefined || isOriginAllowed(config, origin)) done(null, true);
      else done(new ApiError(403, 'origin_not_allowed', 'This origin may not use the API.'), false);
    },
    methods: ['GET', 'PUT', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Content-Encoding', 'If-Match', 'If-None-Match'],
    exposedHeaders: ['ETag', 'Retry-After', 'Date'],
    maxAge: 7200,
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not_found', message: 'No such route.' }));
  app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
    const status = error instanceof ApiError ? error.status : (error.statusCode ?? 500);
    if (error instanceof ApiError && error.retryAfterSeconds !== undefined) reply.header('retry-after', String(error.retryAfterSeconds));
    if (status >= 500 && !(error instanceof ApiError)) {
      req.log.error(error);
      return reply.code(status).send({ error: 'internal', message: 'Something went wrong.' });
    }
    if (error instanceof ApiError) return reply.code(status).send({ error: error.code, message: error.message });
    const code = codeForStatus(status);
    return reply.code(status).send({ error: code, message: CLIENT_MESSAGES[code] ?? 'That request was refused.' });
  });

  healthRoutes(app);
  app.register(async (scope) => {
    scope.removeContentTypeParser('text/plain');
    scope.addHook('onRequest', (req) => enforce(app.auth.rates, app.auth.now(), [['ip', app.auth.rules.perIp, clientKey(req.ip)]]));
    scope.addHook('onSend', async (_req, reply) => {
      reply.header('cache-control', 'no-store');
    });
    accountRoutes(scope, app.exportParts);
    sessionRoutes(scope);
    gardenRoutes(scope, app.exportParts);
    friendRoutes(scope, app.exportParts);
    visitRoutes(scope);
  });
  return app;
}
