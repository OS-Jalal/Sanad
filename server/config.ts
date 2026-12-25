import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const { env } = process;
const port = Number(env.PORT || 4210);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a port number');
const address = new URL(env.PUBLIC_URL || `http://localhost:${port}`);
if (!['http:', 'https:'].includes(address.protocol)) throw new Error('PUBLIC_URL must start with http:// or https://');
if (Boolean(env.LLM_URL) !== Boolean(env.LLM_MODEL)) throw new Error('Set LLM_URL and LLM_MODEL together, or neither');
if (Boolean(env.EMBED_URL) !== Boolean(env.EMBED_MODEL)) throw new Error('Set EMBED_URL and EMBED_MODEL together, or neither');
const data = resolve(env.DATA_DIR || 'data');
mkdirSync(data, { recursive: true, mode: 0o700 });

export const config = {
  port, trustProxy: env.TRUST_PROXY === '1', host: env.HOST || '127.0.0.1', origin: address.origin, secure: address.protocol === 'https:', database: join(data, 'sanad.db'),
  embed: env.EMBED_URL && env.EMBED_MODEL ? { url: env.EMBED_URL, name: env.EMBED_MODEL, key: env.EMBED_KEY } : null,
  ocr: env.OCR !== '0',
  model: env.LLM_URL && env.LLM_MODEL ? { url: env.LLM_URL, name: env.LLM_MODEL, key: env.LLM_KEY } : null,
};
