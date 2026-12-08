import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { ApiError, codeForStatus } from './errors.ts';
import { healthRoutes } from './routes/health.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    config: Config;
  }
}

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/;

export function isOriginAllowed(config: Config, origin: string): boolean {
  return config.allowedOrigins.includes(origin) || (!config.production && LOOPBACK.test(origin));
}

export function buildApp({ db, config }: { db: Db; config: Config }): FastifyInstance {
  const app = Fastify({ logger: config.logLevel === 'silent' ? false : { level: config.logLevel }, bodyLimit: 1_048_576 });
  app.decorate('db', db);
  app.decorate('config', config);

  app.register(cors, {
    origin: (origin, done) => {
      if (origin === undefined || isOriginAllowed(config, origin)) done(null, true);
      else done(new ApiError(403, 'origin_not_allowed', 'This origin may not use the API.'), false);
    },
    methods: ['GET', 'PUT', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Content-Encoding', 'If-Match', 'If-None-Match'],
    exposedHeaders: ['ETag', 'Retry-After'],
    maxAge: 7200,
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not_found', message: 'No such route.' }));
  app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
    const status = error instanceof ApiError ? error.status : (error.statusCode ?? 500);
    if (status >= 500) {
      req.log.error(error);
      return reply.code(status).send({ error: 'internal', message: 'Something went wrong.' });
    }
    const code = error instanceof ApiError ? error.code : codeForStatus(status);
    return reply.code(status).send({ error: code, message: error.message });
  });

  healthRoutes(app);
  return app;
}
