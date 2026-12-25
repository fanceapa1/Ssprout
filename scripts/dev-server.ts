import { resolve } from 'node:path';
import { createServer } from 'vite';

export const root = resolve(import.meta.dirname, '..');

/** A Vite dev server on a free port (from 5199 up), for the scripts that open the app. */
export async function startDevServer(): Promise<{ url: string; close(): Promise<void> }> {
  const server = await createServer({
    root,
    configFile: resolve(root, 'vite.config.ts'),
    logLevel: 'error',
    server: { port: 5199, strictPort: false, host: '127.0.0.1' },
  });
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('could not resolve dev server url');
  return { url, close: () => server.close() };
}
