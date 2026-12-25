import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { loadMigrations } from './src/migrate.ts';

const migrations = await loadMigrations();

/** The commit this build is of, for `/v1/health`: the deploy job's, Render's, or the checkout's. */
function commit() {
  const given = process.env.BUILD_COMMIT || process.env.RENDER_GIT_COMMIT;
  if (given) return given;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const common = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  external: ['@electric-sql/pglite', 'pg-native'],
  define: { __MIGRATIONS__: JSON.stringify(migrations), __COMMIT__: JSON.stringify(commit()) },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
};

// the server that listens (local use, Render), and the function Neon calls
await build({ ...common, entryPoints: ['server/src/main.ts'], outfile: 'server/dist/server.mjs' });
await build({ ...common, entryPoints: ['server/src/neon.ts'], outfile: 'server/dist/function/index.mjs' });
