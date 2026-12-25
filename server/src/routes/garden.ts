import { APP_NAME } from '../../../src/core/app-name.ts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireDevice, type Device } from '../auth/device.ts';
import { ApiError } from '../errors.ts';
import { checkGardenDoc, GARDEN_WIRE_MAX } from '../garden.ts';
import { gardenSnapshot } from '../garden-snapshot.ts';
import { clientKey, enforce } from '../ratelimit.ts';
import { newId } from '../auth/secrets.ts';
import { addGardenBodyParser, sendJson } from '../garden-http.ts';
import { STATE_VERSION } from '../../../src/core/state.ts';
import { readBody } from '../validate.ts';
import { iso, type ExportPart } from './accounts.ts';

interface GardenRow {
  revision: number | bigint;
  schema_version: number;
  doc: unknown;
}

/** Growth a full database still takes for a garden it already holds. */
const SMALL_GROWTH = 256 * 1024;

const REVISION = /^"?(\d{1,15})"?$/;
const etag = (revision: number): string => `"${revision}"`;

/** `If-Match`: `*` (the first write) or one revision. Missing is 428, anything else unreadable is 400. */
function readIfMatch(req: FastifyRequest): '*' | number {
  const header = req.headers['if-match'];
  if (header === undefined || header.trim() === '') throw new ApiError(428, 'precondition_required', 'Say which revision you are saving over (If-Match).');
  if (header.trim() === '*') return '*';
  const m = REVISION.exec(header.trim());
  if (m === null) throw new ApiError(400, 'bad_request', 'If-Match must be a revision or *.');
  return Number(m[1]);
}

/** `If-None-Match` revisions; a value that is not one is ignored (the full document is sent). */
function readIfNoneMatch(req: FastifyRequest): { any: boolean; revisions: number[] } {
  const parts = String(req.headers['if-none-match'] ?? '').split(',').map((p) => p.trim());
  const revisions = parts.flatMap((p) => {
    const m = REVISION.exec(p.replace(/^W\//, ''));
    return m === null ? [] : [Number(m[1])];
  });
  return { any: parts.includes('*'), revisions };
}

export function gardenRoutes(app: FastifyInstance, exportParts: Map<string, ExportPart>): void {
  const { db, auth } = app;
  const devices = new WeakMap<FastifyRequest, Device>();
  const authenticate = async (req: FastifyRequest): Promise<void> => {
    devices.set(req, await requireDevice(app, req));
  };
  const accountOf = (req: FastifyRequest): string => (devices.get(req) as Device).accountId;

  exportParts.set('garden', async (t, accountId) => {
    const { rows } = await t.query<GardenRow & { updated_at: Date }>('SELECT revision, schema_version, doc, updated_at FROM gardens WHERE account_id = $1', [accountId]);
    const row = rows[0];
    return row === undefined ? null : { revision: Number(row.revision), schemaVersion: row.schema_version, updatedAt: iso(row.updated_at), doc: row.doc };
  });

  app.register(async (scope) => {
    addGardenBodyParser(scope);

    scope.get('/v1/garden', { onRequest: authenticate }, async (req, reply) => {
      const match = readIfNoneMatch(req);
      const { rows } = await db.query<GardenRow>(
        `SELECT revision, schema_version, CASE WHEN $3::boolean OR revision = ANY($2::bigint[]) THEN NULL ELSE doc END AS doc
           FROM gardens WHERE account_id = $1`,
        [accountOf(req), match.revisions, match.any],
      );
      const row = rows[0];
      if (row === undefined) throw new ApiError(404, 'no_garden', 'No garden has been saved for this account yet.');
      const revision = Number(row.revision);
      reply.header('etag', etag(revision));
      if (row.doc === null) return reply.code(304).send();
      return sendJson(req, reply, 200, { revision, schemaVersion: row.schema_version, doc: row.doc });
    });

    scope.put('/v1/garden', { bodyLimit: GARDEN_WIRE_MAX, onRequest: [authenticate, async (req) => enforce(auth.rates, auth.now(), [['garden-write', auth.rules.gardenWrite, accountOf(req)]]), async (req) => void readIfMatch(req)] }, async (req, reply) => {
      const condition = readIfMatch(req);
      const fields = readBody(req.body, ['schemaVersion', 'doc']);
      const declared = fields.schemaVersion;
      if (typeof declared !== 'number' || !Number.isInteger(declared) || declared < 1) throw new ApiError(400, 'bad_request', '"schemaVersion" must be a whole number.');
      if (fields.doc === undefined) throw new ApiError(400, 'bad_request', '"doc" is required.');
      const now = auth.now();
      const checked = checkGardenDoc(declared, fields.doc, now);
      if (!checked.ok && checked.kind === 'too-new') throw new ApiError(409, 'server_outdated', 'This server is older than your app. Try again later.');
      if (!checked.ok) return sendJson(req, reply, 422, { error: 'invalid', message: checked.message, path: checked.path });

      const accountId = accountOf(req);
      const held = (await db.query<{ size_bytes: number; visit_salt: string }>('SELECT size_bytes, visit_salt FROM gardens WHERE account_id = $1', [accountId])).rows[0];
      const size = Buffer.byteLength(checked.json);
      const growth = size - (held?.size_bytes ?? 0);
      if (growth > 0) await enforce(auth.rates, now, [['garden-growth-ip', auth.rules.gardenGrowthPerIp, clientKey(req.ip), growth]]);
      if (held === undefined || growth > SMALL_GROWTH) await app.storage.assertRoom(now);
      const salt = held?.visit_salt ?? newId(auth.random);
      const values = [accountId, STATE_VERSION, checked.json, JSON.stringify(gardenSnapshot(checked.state, salt)), size, new Date(now).toISOString()];
      const { rows } =
        condition === '*'
          ? await db.query<GardenRow>(
              `INSERT INTO gardens (account_id, revision, schema_version, doc, snapshot, size_bytes, updated_at, visit_salt)
               VALUES ($1, 1, $2, $3::jsonb, $4::jsonb, $5, $6, $7) ON CONFLICT (account_id) DO NOTHING RETURNING revision`,
              [...values, salt],
            )
          : await db.query<GardenRow>(
              `UPDATE gardens SET revision = revision + 1, schema_version = $2, doc = $3::jsonb, snapshot = $4::jsonb, size_bytes = $5, updated_at = $6
                WHERE account_id = $1 AND revision = $7 AND schema_version <= $8 RETURNING revision`,
              [...values, condition, declared],
            );
      if (rows[0] !== undefined) {
        const revision = Number(rows[0].revision);
        reply.header('etag', etag(revision));
        return sendJson(req, reply, 200, { revision, schemaVersion: STATE_VERSION });
      }

      const current = (await db.query<GardenRow>('SELECT revision, schema_version, doc FROM gardens WHERE account_id = $1', [accountId])).rows[0];
      if (current !== undefined && current.schema_version > declared) {
        throw new ApiError(409, 'client_outdated', `A newer ${APP_NAME} is needed to keep this garden in step.`);
      }
      const lost = { error: 'precondition_failed', message: 'Someone saved first. Merge and try again.' };
      if (current === undefined) return sendJson(req, reply, 412, { ...lost, revision: null, schemaVersion: null, doc: null });
      reply.header('etag', etag(Number(current.revision)));
      return sendJson(req, reply, 412, { ...lost, revision: Number(current.revision), schemaVersion: current.schema_version, doc: current.doc });
    });
  });
}
