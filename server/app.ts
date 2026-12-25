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
import { fuse } from '../core/search.ts';
import { canSee } from './access.ts';
import { adminRoutes } from './admin.ts';
import { fingerprint, Limiter, newToken, sha256 } from './auth.ts';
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
  /** Turns texts into vectors, for search by meaning. */
  embed?: { name: string; embed: (texts: string[]) => Promise<number[][]> } | null;
  /** Reads a PDF that holds only pictures of pages. */
  ocr?: (bytes: Uint8Array) => Promise<string[]>;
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
const Change = z.object({
  folder: z.string().min(1).max(60).optional(),
  name: z.string().min(1).max(150).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
}).refine((c) => c.folder !== undefined || c.name !== undefined || c.tags !== undefined);
const cleanName = (name: string) => name.normalize('NFC').replace(/[\p{Cc}\\/]/gu, '').trim().slice(-150);

export function makeApp(options: Options) {
  const { store, model = null, embed = null, visitor } = options;
  const cookie = options.secure ? '__Host-sanad' : 'sanad';
  const library = new Library(store.documents());

  const limiter = new Limiter();
  const asking = new Set<number>();
  const summary = ({ doc, clauses: list }: Entry) => ({ id: doc.id, name: doc.name, folder: doc.folder, size: doc.size, added: doc.added, by: doc.by, pages: doc.pages.length, clauses: list.filter((c) => c.label).length, tags: doc.tags, ocr: doc.ocr });
  const record = (c: Context<Env>, action: string, target: string) => store.record({ at: Date.now(), user: c.get('user').name, action, target });

  /** Gives a document its vectors, from storage or from the model. Word search works without them. */
  async function meaning({ doc, passages }: Entry) {
    if (!embed) return;
    try {
      let vectors = store.vectors(doc.id, embed.name);
      if (vectors?.length !== passages.length) {
        vectors = [];
        for (let i = 0; i < passages.length; i += 32) vectors.push(...await embed.embed(passages.slice(i, i + 32).map((p) => `${p.label ?? ''} ${p.text}`)));
        if (!library.get(doc.id)) return; // deleted while the model worked
        store.saveVectors(doc.id, embed.name, vectors);
      }
      library.setVectors(doc.id, vectors);
    } catch (error) { options.log?.(error); }
  }
  // documents added before the model was set, one after another, without holding up the start
  if (embed) void (async () => { for (const e of library.all()) await meaning(e); })();

  // folders are read on every request, so a change of access counts at once
  const seen = (c: Context<Env>) => new Map(store.folders().filter((f) => canSee(c.get('user'), f)).map((f) => [f.id, f]));
  const visibleTo = (user: User) => {
    const folders = new Set(store.folders().filter((f) => canSee(user, f)).map((f) => f.id));
    return library.all().filter((e) => user.role === 'admin' || folders.has(e.doc.folder));
  };
  const visible = (c: Context<Env>) => visibleTo(c.get('user'));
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

  // calendar programs send no cookie: the secret in the address says whose dates to show
  app.get('/feed/:file', async (c) => {
    const token = /^([0-9a-f]{64})\.ics$/.exec(c.req.param('file'))?.[1];
    const user = token ? store.feedUser(await sha256(token)) : null;
    if (!user) throw fail(404, 'gone');
    c.header('Cache-Control', 'no-store');
    return calendarFor(c, user);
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
    const name = cleanName(file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = await fingerprint(bytes);
    // only among what this person sees, so that nothing hidden is given away
    const unique = () => { if (visible(c).some((e) => e.doc.hash === hash)) throw fail(409, 'duplicate'); };
    unique();
    let pages: string[];
    let ocr = false;
    try {
      pages = await options.parse(name, bytes);
    } catch (error) {
      if (!(error instanceof FileError && error.message === 'no_text' && /\.pdf$/i.test(name) && options.ocr)) throw error;
      pages = await options.ocr(bytes);
      ocr = true;
    }
    // reading takes time: the folder may have changed, and the same file may have arrived meanwhile
    target(c, folder);
    unique();
    const doc: Doc = { id: crypto.randomUUID(), name, size: bytes.length, added: Date.now(), by: c.get('user').name, pages, folder, tags: [], hash, ocr };
    store.addDocument(doc, bytes);
    record(c, 'upload', name);
    const added = library.add(doc);
    await meaning(added);
    return c.json(summary(added), 201);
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
    const { folder, name, tags } = await body(c, Change);
    const found = entry(c, c.req.param('id'));
    if (folder !== undefined) target(c, folder);
    let renamed: string | undefined;
    if (name !== undefined) {
      renamed = cleanName(name);
      if (!renamed) throw fail(400, 'bad_request');
      // the extension says what the downloaded file is, so it stays
      const extension = /\.(pdf|docx|txt|md)$/i.exec(found.doc.name)?.[0] ?? '';
      if (!renamed.toLowerCase().endsWith(extension.toLowerCase())) renamed += extension;
    }
    const change = { ...(folder !== undefined && { folder }), ...(renamed && { name: renamed }), ...(tags && { tags: [...new Set(tags)] }) };
    store.updateDocument(found.doc.id, change);
    Object.assign(found.doc, change);
    record(c, folder !== undefined ? 'move' : 'edit', found.doc.name);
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
    store.addHistory(c.get('user').id, question, Date.now());
    let hits = library.index.search(question, { docs: allowed });
    if (embed && allowed.length) {
      try {
        const [vector] = await embed.embed([question]);
        // the folders are read again: the model takes time
        const still = new Set(visible(c).map((e) => e.doc.id));
        hits = fuse(hits, library.nearest(vector!, allowed.filter((id) => still.has(id)))).filter((h) => still.has(h.doc));
      } catch (error) { options.log?.(error); }
    }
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

  app.get('/api/history', (c) => c.json(store.history(c.get('user').id)));
  app.delete('/api/history', (c) => {
    store.clearHistory(c.get('user').id);
    return c.json({});
  });

  const dates = (user: User) => visibleTo(user).flatMap(({ doc, clauses: list }) => list.flatMap((clause, i) => clause.facts.map((fact) => ({
    doc: doc.id, name: doc.name, clause: i, label: clause.label, page: clause.page, text: clause.text, type: fact.type, span: fact.span, date: fact.date ?? null,
  }))));
  app.get('/api/facts', (c) => c.json(dates(c.get('user'))));
  app.get('/api/calendar.ics', (c) => calendarFor(c, c.get('user')));
  app.get('/api/feed', (c) => c.json({ active: store.hasFeed(c.get('user').id) }));
  app.post('/api/feed', async (c) => {
    if (visitor) throw fail(403, 'readers');
    const token = newToken();
    store.setFeed(c.get('user').id, await sha256(token));
    record(c, 'feed', '');
    return c.json({ url: `${options.origin}/feed/${token}.ics` });
  });
  app.delete('/api/feed', (c) => {
    store.setFeed(c.get('user').id, null);
    return c.json({});
  });
  function calendarFor(c: Context, user: User) {
    const events = dates(user).filter((f) => f.date).map((f) => ({ id: `${f.doc}-${f.clause}-${f.span[0]}`, date: f.date!, title: [f.name.replace(/\.\w+$/, ''), f.label].filter(Boolean).join('، '), note: f.text }));
    return c.body(calendar(events, new Date()), 200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="sanad.ics"' });
  }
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
