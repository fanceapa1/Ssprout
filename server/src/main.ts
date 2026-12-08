import { buildApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { bundledMigrations, migrate } from './migrate.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = await openDb(config.database);
  const applied = await migrate(db, await bundledMigrations());
  const app = buildApp({ db, config });

  const stop = async (): Promise<void> => {
    await app.close();
    await db.close();
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  app.log.info({ applied }, 'migrations applied');
  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? `Configuration error: ${error.message}` : error);
  process.exit(1);
});
