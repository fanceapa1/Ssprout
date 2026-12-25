import { buildApp } from './app.ts';
import { ConfigError, loadConfig, requireProxyChoice } from './config.ts';
import { openDb } from './db.ts';
import { bundledMigrations, migrate } from './migrate.ts';
import { runUpkeep } from './upkeep.ts';

const UPKEEP_EVERY_MS = 12 * 60 * 60_000;

async function main(): Promise<void> {
  requireProxyChoice();
  const config = loadConfig();
  const db = await openDb(config.database);
  const applied = await migrate(db, await bundledMigrations());
  const app = buildApp({ db, config });

  const upkeep = (): Promise<void> =>
    runUpkeep(db, Date.now()).then(
      (deleted) => app.log.info({ deleted }, 'upkeep done'),
      (error: unknown) => app.log.error(error, 'upkeep failed'),
    );
  const timer = setInterval(upkeep, UPKEEP_EVERY_MS);

  const stop = async (): Promise<void> => {
    clearInterval(timer);
    await app.close();
    await db.close();
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  app.log.info({ applied }, 'migrations applied');
  await app.listen({ host: config.host, port: config.port });
  void upkeep();
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? `Configuration error: ${error.message}` : error);
  process.exit(1);
});
