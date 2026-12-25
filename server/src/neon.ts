import { buildApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { bundledMigrations, migrate } from './migrate.ts';
import { calmDb } from './db-down.ts';
import { createHandler, lazily, parseClientAddress } from './function.ts';
import { runUpkeep } from './upkeep.ts';

/** The entry on Neon Functions. Migrations are the deploy job's; `main.ts` is the entry everywhere else. */
const fetch = lazily(
  async () => {
    const config = loadConfig();
    const clientAddress = parseClientAddress(process.env.CLIENT_ADDRESS);
    const db = calmDb(await openDb(config.database), (error) => app.log.warn({ reason: (error as Error).message }, 'database away'));
    if (config.database.kind === 'pglite') await migrate(db, await bundledMigrations()); // local runs only
    const app = buildApp({ db, config });
    await app.ready();
    // only on Neon is the trigger header proof of who calls
    const onNeon = Boolean(process.env.NEON_BRANCH_ID);
    return createHandler(app, { clientAddress, ...(onNeon ? { upkeep: () => runUpkeep(db, Date.now()) } : {}) });
  },
  (error) => console.error(error instanceof ConfigError ? `Configuration error: ${error.message}` : error),
);

export default { fetch };
