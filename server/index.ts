import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage } from 'node:http';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { makeApp } from './app.ts';
import { config } from './config.ts';
import { embedder } from './embed.ts';
import { chatModel } from './model.ts';
import { findOcr } from './ocr.ts';
import { parseInWorker } from './parse.ts';
import { checkPassword, hashPassword } from './password.ts';
import { SqliteStore } from './sqlite.ts';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const store = new SqliteStore(config.database);
if (!store.users().some((u) => u.role === 'admin' && u.active)) console.log('There is no admin yet. Add one: npm run user -- add <name> --admin');
if (!existsSync('dist/index.html')) console.log('The pages are not built yet. Run: npm run build');
// the server itself speaks plain http, so https means there is a proxy in front, and every request comes from it
const hidden = config.secure && !config.trustProxy;
if (hidden) console.log('Behind a reverse proxy, set TRUST_PROXY=1 so password tries are counted per visitor.');
const ocr = config.ocr ? await findOcr() : undefined;
if (ocr) console.log('Scanned PDFs will be read with tesseract.');
const app = makeApp({
  store, parse: parseInWorker, checkPassword, hashPassword,
  // behind a proxy every request comes from the proxy, which writes the real address last in this header
  client: (request, env) => hidden ? '' : (config.trustProxy && request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim())
    || (env as { incoming?: IncomingMessage }).incoming?.socket.remoteAddress || '',
  secure: config.secure, origin: config.origin,
  ...(ocr && { ocr }),
  embed: config.embed && embedder(config.embed.url, config.embed.name, config.embed.key),
  model: config.model && chatModel(config.model.url, config.model.name, config.model.key),
  log: (error) => console.error(new Date().toISOString(), error instanceof Error ? `${error.name}: ${error.message}` : error),
});
app.use('*', serveStatic({ root: './dist' }));
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => console.log(`Sanad is ready at ${config.origin}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close(() => { store.close(); process.exit(0); }));
