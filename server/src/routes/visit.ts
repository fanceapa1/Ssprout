import type { FastifyInstance } from 'fastify';
import type { VisitAnswer } from '../../../src/core/visit.ts';
import { UUID } from '../auth/secrets.ts';
import { ApiError } from '../errors.ts';
import { openGarden, openSnapshotSize } from '../friends/store.ts';
import { sendJson } from '../garden-http.ts';
import { storedOrDerived } from '../garden-snapshot.ts';
import { spendGarden } from '../traffic.ts';
import { requireNamed } from './friends.ts';

const resting = () => new ApiError(403, 'resting', 'This garden is resting.');

/** A friend's garden. Everything that is not an open garden of a friend gives the one `resting` answer. */
export function visitRoutes(app: FastifyInstance): void {
  const { db, auth } = app;

  app.get('/v1/friends/:id/garden', async (req, reply) => {
    const device = await requireNamed(app, req);
    const id = (req.params as { id: string }).id;
    if (UUID.test(id)) await spendGarden(app, req, device.accountId, await openSnapshotSize(db, device.accountId, id));
    const garden = UUID.test(id) ? await openGarden(db, device.accountId, id) : null;
    if (garden === null) throw resting();
    const answer: VisitAnswer = { displayName: garden.displayName, snapshot: await storedOrDerived(db, id, garden.snapshot, auth.now()) };
    return sendJson(req, reply, 200, answer);
  });
}
