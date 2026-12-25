/** The API. It uses only web standards, so the demo runs this same file inside the browser. */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { answer, type Model } from '../core/answer.ts';
import { compare } from '../core/compare.ts';
import { calendar } from '../core/facts.ts';
import { FileError, LIMITS } from '../core/parse.ts';
import { canSee } from './access.ts';
import { adminRoutes } from './admin.ts';
import { Limiter, newToken, sha256 } from './auth.ts';
import { body, fail, Name, NewPassword, type Env } from './http.ts';
import { Library, type Entry } from './library.ts';
import { PUBLIC, type Doc, type Store, type User } from './store.ts';

export interface Options {
  store: Store;
  parse: (name: string, bytes: Uint8Array) => Promise<string[]>;
  checkPassword: (password: string, hash: string | null) => Promise<boolean>;
  /** Without it, passwords cannot be set from the pages. */
  hashPassword?: (password: string) => Promise<string>;
  /** The address a request comes from, for counting password tries. */
  client?: (request: Request, env: unknown) => string;
  model?: Model | null;
  /** Set for https: cookies then travel only over it. */
  secure?: boolean;
  /** The address people open. Requests that change something must come from it. */
  origin: string;
  /** The demo has one visitor and no sign-in. */
  visitor?: User;
  log?: (error: unknown) => void;
}

const WEEK = 7 * 86_400_000;
const Login = z.object({ name: Name, password: z.string().min(1).max(200) });
const Password = z.object({ current: z.string().min(1).max(200), password: NewPassword });
const Question = z.object({ question: z.string().trim().min(2).max(500), docs: z.array(z.string().max(60)).max(500).optional() });
const Move = z.object({ folder: z.string().min(1).max(60) });

export function makeApp(options: Options) {
  const { store, model = null, visitor } = options;
  const cookie = options.secure ? '__Host-sanad' : 'sanad';
  const library = new Library(store.documents());

  const limiter = new Limiter();
  const asking = new Set<number>();
  const summary = ({ doc, clauses: list }: Entry) => ({ id: doc.id, name: doc.name, folder: doc.folder, size: doc.size, added: doc.added, by: doc.by, pages: doc.pages.length, clauses: list.filter((c) => c.label).length });
  const record = (c: Context<Env>, action: string, target: string) => store.record({ at: Date.now(), user: c.get('user').name, action, target });

  // folders are read on every request, so a change of access counts at once
  const seen = (c: Context<Env>) => new Map(store.folders().filter((f) => canSee(c.get('user'), f)).map((f) => [f.id, f]));
  const visible = (c: Context<Env>) => {
    const folders = seen(c);
    return library.all().filter((e) => c.get('user').role === 'admin' || folders.has(e.doc.folder));
  };
  // a hidden document or folder answers exactly like a missing one
  const entry = (c: Context<Env>, id: string) => visible(c).find((e) => e.doc.id === id) ?? (() => { throw fail(404, 'gone'); })();
  const target = (c: Context<Env>, id: string) => seen(c).get(id) ?? (() => { throw fail(404, 'gone'); })();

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

  /** Five tries for one name from one address, thirty from one address. Another address is not locked out. */
  async function checked(c: Context, name: string, password: string): Promise<User> {
    const address = options.client?.(c.req.raw, c.env) ?? '';
    const [one, all] = [`${address}\n${name}`, address];
    const now = Date.now();
    // without an address everyone would share one count, and thirty wrong tries would shut everyone out
    if ((address && !limiter.try(all, 30, now)) || !limiter.try(one, 5, now)) throw fail(429, 'wait');
    const user = store.user(name);
    if (!(await options.checkPassword(password, user?.password ?? null)) || !user?.active) throw fail(401, 'login');
    limiter.clear(one);
    limiter.forgive(all);
    return user;
  }

  app.post('/api/login', async (c) => {
    const { name, password } = await body(c, Login);
    const user = await checked(c, name, password);
    const token = newToken();
    store.addSession(await sha256(token), user.id, Date.now() + WEEK);
    store.record({ at: Date.now(), user: user.name, action: 'login', target: '' });
    setCookie(c, cookie, token, { httpOnly: true, sameSite: 'Strict', secure: options.secure ?? false, path: '/', maxAge: WEEK / 1000 });
    return c.json({ name: user.name });
  });

  app.use('/api/*', async (c, next) => {
    const token = getCookie(c, cookie);
    const session = token ? await sha256(token) : '';
    const user = visitor ?? (token ? store.session(session, Date.now()) : null);
    if (!user) throw fail(401, 'signed_out');
    c.set('user', user);
    c.set('session', session);
    await next();
  });
  const editor = (c: Context<Env>) => { if (c.get('user').role === 'reader') throw fail(403, 'readers'); };

  app.post('/api/logout', (c) => {
    store.dropSession(c.get('session'));
    deleteCookie(c, cookie, { path: '/', secure: options.secure ?? false });
    return c.json({});
  });
  app.get('/api/me', (c) => {
    const { name, role } = c.get('user');
    return c.json({ name, role, editor: role !== 'reader', model: model?.name ?? null });
  });
  app.post('/api/password', async (c) => {
    const { current, password } = await body(c, Password);
    if (visitor || !options.hashPassword) throw fail(403, 'readers');
    const { id, name } = await checked(c, c.get('user').name, current);
    store.updateUser(id, { password: await options.hashPassword(password) });
    store.dropSessions(id, c.get('session'));
    record(c, 'password', name);
    return c.json({});
  });

  app.get('/api/folders', (c) => {
    const admin = c.get('user').role === 'admin';
    return c.json([...seen(c).values()].map(({ id, name, everyone, members }) => ({ id, name, everyone, ...(admin && { members }) })));
  });
  app.get('/api/documents', (c) => c.json(visible(c).map(summary)));
  app.post('/api/documents', async (c) => {
    editor(c);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    const folder = form?.get('folder') ?? PUBLIC.id;
    if (!(file instanceof File) || typeof folder !== 'string') throw fail(400, 'bad_request');
    target(c, folder);
    const name = file.name.normalize('NFC').replace(/[\p{Cc}\\/]/gu, '').trim().slice(-150);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pages = await options.parse(name, bytes);
    target(c, folder); // reading takes time, and the folder may have changed
    const doc: Doc = { id: crypto.randomUUID(), name, size: bytes.length, added: Date.now(), by: c.get('user').name, pages, folder };
    store.addDocument(doc, bytes);
    record(c, 'upload', name);
    return c.json(summary(library.add(doc)), 201);
  });
  app.get('/api/documents/:id', (c) => {
    const found = entry(c, c.req.param('id'));
    return c.json({ ...summary(found), text: found.clauses });
  });
  app.get('/api/documents/:id/file', (c) => {
    const { doc } = entry(c, c.req.param('id'));
    const file = store.file(doc.id);
    if (!file) throw fail(404, 'gone');
    // always a download: a file from someone else must not open as a page of this site
    return c.body(file.slice().buffer, 200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(doc.name).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)}` });
  });
  app.patch('/api/documents/:id', async (c) => {
    editor(c);
    const { folder } = await body(c, Move);
    const found = entry(c, c.req.param('id'));
    target(c, folder);
    store.moveDocument(found.doc.id, folder);
    found.doc.folder = folder;
    record(c, 'move', found.doc.name);
    return c.json(summary(found));
  });
  app.delete('/api/documents/:id', (c) => {
    editor(c);
    const { doc } = entry(c, c.req.param('id'));
    store.deleteDocument(doc.id);
    library.remove(doc.id);
    record(c, 'delete', doc.name);
    return c.json({});
  });

  app.post('/api/ask', async (c) => {
    const { question, docs } = await body(c, Question);
    const allowed = visible(c).map((e) => e.doc.id).filter((id) => !docs?.length || docs.includes(id));
    const hits = library.index.search(question, { docs: allowed });
    const found = hits.map((h) => ({ ...h, name: library.get(h.doc)!.doc.name }));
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

  const dates = (c: Context<Env>) => visible(c).flatMap(({ doc, clauses: list }) => list.flatMap((clause, i) => clause.facts.map((fact) => ({
    doc: doc.id, name: doc.name, clause: i, label: clause.label, page: clause.page, text: clause.text, type: fact.type, span: fact.span, date: fact.date ?? null,
  }))));
  app.get('/api/facts', (c) => c.json(dates(c)));
  app.get('/api/calendar.ics', (c) => {
    const events = dates(c).filter((f) => f.date).map((f) => ({ id: `${f.doc}-${f.clause}-${f.span[0]}`, date: f.date!, title: [f.name.replace(/\.\w+$/, ''), f.label].filter(Boolean).join('، '), note: f.text }));
    return c.body(calendar(events, new Date()), 200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="sanad.ics"' });
  });
  app.get('/api/compare', (c) => {
    const [a, b] = [entry(c, c.req.query('before') ?? ''), entry(c, c.req.query('after') ?? '')];
    if (Math.max(a.clauses.length, b.clauses.length) > 1500) throw fail(413, 'too_long');
    return c.json(compare(a.clauses, b.clauses));
  });
  adminRoutes(app, { store, library, record, ...(options.hashPassword && { hashPassword: options.hashPassword }) });
  app.all('/api/*', () => { throw fail(404, 'gone'); });

  app.onError((error) => {
    if (error instanceof HTTPException) return error.getResponse();
    if (error instanceof FileError) return Response.json({ error: error.message }, { status: 400 });
    options.log?.(error);
    return Response.json({ error: 'server' }, { status: 500 });
  });
  return app;
}
