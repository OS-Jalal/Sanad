/** The API. It uses only web standards, so the demo runs this same file inside the browser. */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { answer, type Model } from '../core/answer.ts';
import { clauses, passages, type Clause } from '../core/clauses.ts';
import { compare } from '../core/compare.ts';
import { calendar, facts, type Fact } from '../core/facts.ts';
import { FileError, LIMITS } from '../core/parse.ts';
import { Index } from '../core/search.ts';
import { PUBLIC, type Doc, type Store, type User } from './store.ts';

export interface Options {
  store: Store;
  parse: (name: string, bytes: Uint8Array) => Promise<string[]>;
  checkPassword: (password: string, hash: string | null) => Promise<boolean>;
  model?: Model | null;
  /** Set for https: cookies then travel only over it. */
  secure?: boolean;
  /** The address people open. Requests that change something must come from it. */
  origin: string;
  /** The demo has one visitor and no sign-in. */
  visitor?: User;
  log?: (error: unknown) => void;
}
interface Entry { doc: Doc; clauses: (Clause & { facts: Fact[] })[] }
type Env = { Variables: { user: User } };

const WEEK = 7 * 86_400_000;
const Login = z.object({ name: z.string().trim().min(1).max(60), password: z.string().min(1).max(200) });
const Question = z.object({ question: z.string().trim().min(2).max(500), docs: z.array(z.string().max(60)).max(500).optional() });
const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502, code: string) => new HTTPException(status, { res: Response.json({ error: code }, { status }) });
const sha256 = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');

export function makeApp(options: Options) {
  const { store, model = null, visitor } = options;
  const cookie = options.secure ? '__Host-sanad' : 'sanad';
  const library = new Map<string, Entry>();
  let index = new Index([]);
  const open = (doc: Doc) => library.set(doc.id, { doc, clauses: clauses(doc.pages).map((c) => ({ ...c, facts: facts(c.text) })) });
  const reindex = () => { index = new Index([...library.values()].flatMap((e) => passages(e.doc.id, e.clauses))); };
  store.documents().forEach(open);
  reindex();

  const failures = new Map<string, { count: number; until: number }>();
  const asking = new Set<number>();
  const summary = ({ doc, clauses: list }: Entry) => ({ id: doc.id, name: doc.name, size: doc.size, added: doc.added, by: doc.by, pages: doc.pages.length, clauses: list.filter((c) => c.label).length });
  const entry = (id: string) => library.get(id) ?? (() => { throw fail(404, 'gone'); })();
  async function body<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw fail(400, 'bad_request');
    return parsed.data;
  }

  const app = new Hono<Env>();
  app.use(secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:'], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], objectSrc: ["'none'"] },
    strictTransportSecurity: options.secure ? 'max-age=31536000' : false,
    referrerPolicy: 'no-referrer',
  }));
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (!visitor && !['GET', 'HEAD'].includes(c.req.method) && c.req.header('Origin') !== options.origin) throw fail(403, 'origin');
    await next();
  });
  app.use('/api/*', bodyLimit({ maxSize: LIMITS.bytes + 100_000, onError: () => { throw fail(413, 'too_big'); } }));

  app.post('/api/login', async (c) => {
    const { name, password } = await body(c, Login);
    const now = Date.now();
    for (const [key, f] of failures) if (f.until < now) failures.delete(key);
    const failure = failures.get(name);
    if (failure && failure.count >= 5) throw fail(429, 'wait');
    // counted before the slow check, so parallel guesses are counted too
    failures.set(name, { count: (failure?.count ?? 0) + 1, until: now + 5 * 60_000 });
    const user = store.user(name);
    if (!(await options.checkPassword(password, user?.password ?? null)) || !user?.active) throw fail(401, 'login');
    failures.delete(name);
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.addSession(await sha256(token), user.id, now + WEEK);
    setCookie(c, cookie, token, { httpOnly: true, sameSite: 'Strict', secure: options.secure ?? false, path: '/', maxAge: WEEK / 1000 });
    return c.json({ name: user.name });
  });

  app.use('/api/*', async (c, next) => {
    const token = getCookie(c, cookie);
    const user = visitor ?? (token ? store.session(await sha256(token), Date.now()) : null);
    if (!user) throw fail(401, 'signed_out');
    c.set('user', user);
    await next();
  });
  const editor = (c: Context<Env>) => { if (c.get('user').role === 'reader') throw fail(403, 'readers'); };

  app.post('/api/logout', async (c) => {
    store.dropSession(await sha256(getCookie(c, cookie) ?? ''));
    deleteCookie(c, cookie, { path: '/', secure: options.secure ?? false });
    return c.json({});
  });
  app.get('/api/me', (c) => {
    const { name, role } = c.get('user');
    return c.json({ name, role, editor: role !== 'reader', model: model?.name ?? null });
  });

  app.get('/api/documents', (c) => c.json([...library.values()].map(summary)));
  app.post('/api/documents', async (c) => {
    editor(c);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) throw fail(400, 'bad_request');
    const name = file.name.normalize('NFC').replace(/[\p{Cc}\\/]/gu, '').trim().slice(-150);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pages = await options.parse(name, bytes);
    const doc: Doc = { id: crypto.randomUUID(), name, size: bytes.length, added: Date.now(), by: c.get('user').name, pages, folder: PUBLIC.id };
    store.addDocument(doc, bytes);
    open(doc);
    reindex();
    return c.json(summary(library.get(doc.id)!), 201);
  });
  app.get('/api/documents/:id', (c) => {
    const found = entry(c.req.param('id'));
    return c.json({ ...summary(found), text: found.clauses });
  });
  app.get('/api/documents/:id/file', (c) => {
    const { doc } = entry(c.req.param('id'));
    const file = store.file(doc.id);
    if (!file) throw fail(404, 'gone');
    // always a download: a file from someone else must not open as a page of this site
    return c.body(file.slice().buffer, 200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(doc.name).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)}` });
  });
  app.delete('/api/documents/:id', (c) => {
    editor(c);
    const { doc } = entry(c.req.param('id'));
    store.deleteDocument(doc.id);
    library.delete(doc.id);
    reindex();
    return c.json({});
  });

  app.post('/api/ask', async (c) => {
    const { question, docs } = await body(c, Question);
    const hits = index.search(question, docs?.length ? { docs } : {});
    const found = hits.map((h) => ({ ...h, name: entry(h.doc).doc.name }));
    if (!model || !hits.length) return c.json({ hits: found, statements: null });
    const { id } = c.get('user');
    if (asking.has(id)) throw fail(429, 'busy'); // one question at a time for each person
    asking.add(id);
    try {
      return c.json({ hits: found, statements: await answer(model, question, hits) });
    } catch (error) {
      options.log?.(error);
      return c.json({ hits: found, statements: null, error: 'model' }); // the passages are still useful
    } finally {
      asking.delete(id);
    }
  });

  const dates = () => [...library.values()].flatMap(({ doc, clauses: list }) => list.flatMap((clause, i) => clause.facts.map((fact) => ({
    doc: doc.id, name: doc.name, clause: i, label: clause.label, page: clause.page, text: clause.text, type: fact.type, span: fact.span, date: fact.date ?? null,
  }))));
  app.get('/api/facts', (c) => c.json(dates()));
  app.get('/api/calendar.ics', (c) => {
    const events = dates().filter((f) => f.date).map((f) => ({ id: `${f.doc}-${f.clause}-${f.span[0]}`, date: f.date!, title: [f.name.replace(/\.\w+$/, ''), f.label].filter(Boolean).join('، '), note: f.text }));
    return c.body(calendar(events, new Date()), 200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="sanad.ics"' });
  });
  app.get('/api/compare', (c) => {
    const [a, b] = [entry(c.req.query('before') ?? ''), entry(c.req.query('after') ?? '')];
    if (Math.max(a.clauses.length, b.clauses.length) > 1500) throw fail(413, 'too_long');
    return c.json(compare(a.clauses, b.clauses));
  });
  app.all('/api/*', () => { throw fail(404, 'gone'); });

  app.onError((error) => {
    if (error instanceof HTTPException) return error.getResponse();
    if (error instanceof FileError) return Response.json({ error: error.message }, { status: 400 });
    options.log?.(error);
    return Response.json({ error: 'server' }, { status: 500 });
  });
  return app;
}
