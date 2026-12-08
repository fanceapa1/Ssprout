import { build } from 'esbuild';
import { loadMigrations } from './src/migrate.ts';

const migrations = await loadMigrations();

await build({
  entryPoints: ['server/src/main.ts'],
  outfile: 'server/dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  external: ['@electric-sql/pglite', 'pg-native'],
  define: { __MIGRATIONS__: JSON.stringify(migrations) },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});
