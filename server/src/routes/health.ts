import type { FastifyInstance } from 'fastify';
import { VERSION } from '../version.ts';

export function healthRoutes(app: FastifyInstance): void {
  app.get('/v1/health', () => ({ ok: true, version: VERSION }));
}
