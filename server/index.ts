import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { makeApp } from './app.ts';
import { config } from './config.ts';
import { chatModel } from './model.ts';
import { parseInWorker } from './parse.ts';
import { checkPassword } from './password.ts';
import { SqliteStore } from './sqlite.ts';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const store = new SqliteStore(config.database);
if (!store.users().length) console.log('There are no users yet. Add one: npm run user -- add <name> --editor');
if (!existsSync('dist/index.html')) console.log('The pages are not built yet. Run: npm run build');
const app = makeApp({
  store, parse: parseInWorker, checkPassword, secure: config.secure, origin: config.origin,
  model: config.model && chatModel(config.model.url, config.model.name, config.model.key),
  log: (error) => console.error(new Date().toISOString(), error instanceof Error ? `${error.name}: ${error.message}` : error),
});
app.use('*', serveStatic({ root: './dist' }));
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => console.log(`Sanad is ready at ${config.origin}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close(() => { store.close(); process.exit(0); }));
