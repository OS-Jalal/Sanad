/** People, folders and the activity log: for admins only. */
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { body, fail, Name, NewPassword, type Env } from './http.ts';
import type { Library } from './library.ts';
import { PUBLIC, type Folder, type Store, type User } from './store.ts';

const Role = z.enum(['admin', 'editor', 'reader']);
const NewUser = z.object({ name: Name, password: NewPassword, role: Role });
const Change = z.object({ role: Role.optional(), active: z.boolean().optional(), password: NewPassword.optional() });
const FolderBody = z.object({ name: Name, everyone: z.boolean(), members: z.array(z.number().int()).max(1000) });
const person = ({ id, name, role, active }: User) => ({ id, name, role, active });

export interface AdminOptions {
  store: Store;
  library: Library;
  hashPassword?: (password: string) => Promise<string>;
  record: (c: Context<Env>, action: string, target: string) => void;
}

export function adminRoutes(app: Hono<Env>, { store, library, hashPassword, record }: AdminOptions) {
  const admin = (c: Context<Env>) => { if (c.get('user').role !== 'admin') throw fail(403, 'admins'); };
  const hashed = (password: string) => {
    if (!hashPassword) throw fail(403, 'admins'); // the demo keeps no passwords
    return hashPassword(password);
  };

  app.get('/api/users', (c) => { admin(c); return c.json(store.users().map(person)); });
  app.post('/api/users', async (c) => {
    admin(c);
    const { name, password, role } = await body(c, NewUser);
    const hash = await hashed(password);
    if (store.user(name)) throw fail(409, 'exists'); // checked after the slow step, so two requests cannot both pass
    const user = store.saveUser(name, hash, role);
    record(c, 'user_add', name);
    return c.json(person(user), 201);
  });
  app.patch('/api/users/:id', async (c) => {
    admin(c);
    const { role, active, password } = await body(c, Change);
    const hash = password === undefined ? undefined : await hashed(password);
    const id = Number(c.req.param('id'));
    const user = store.users().find((u) => u.id === id);
    if (!user) throw fail(404, 'gone');
    // so that there is always an admin
    if (id === c.get('user').id && (role !== undefined || active !== undefined)) throw fail(409, 'self');
    store.updateUser(id, { ...(role && { role }), ...(active !== undefined && { active }), ...(hash && { password: hash }) });
    if (hash || active === false) store.dropSessions(id, id === c.get('user').id ? c.get('session') : undefined);
    record(c, 'user_change', user.name);
    return c.json(person(store.users().find((u) => u.id === id)!));
  });

  async function folder(c: Context<Env>, id: string): Promise<Folder> {
    const { name, everyone, members } = await body(c, FolderBody);
    const known = new Set(store.users().map((u) => u.id));
    if (!members.every((m) => known.has(m))) throw fail(400, 'bad_request');
    if (store.folders().some((f) => f.id !== id && f.name === name)) throw fail(409, 'exists');
    return { id, name, everyone, members: [...new Set(members)].sort((a, b) => a - b) };
  }
  const existing = (id: string) => {
    if (id === PUBLIC.id) throw fail(409, 'public');
    const found = store.folders().find((f) => f.id === id);
    if (!found) throw fail(404, 'gone');
    return found;
  };
  app.post('/api/folders', async (c) => {
    admin(c);
    const made = await folder(c, crypto.randomUUID());
    store.saveFolder(made);
    record(c, 'folder_add', made.name);
    return c.json(made, 201);
  });
  app.patch('/api/folders/:id', async (c) => {
    admin(c);
    const { id } = existing(c.req.param('id'));
    const made = await folder(c, id);
    existing(id); // it may have been deleted while the request was read
    store.saveFolder(made);
    record(c, 'folder_change', made.name);
    return c.json(made);
  });
  app.delete('/api/folders/:id', (c) => {
    admin(c);
    const found = existing(c.req.param('id'));
    if (library.all().some((e) => e.doc.folder === found.id)) throw fail(409, 'not_empty');
    store.deleteFolder(found.id);
    record(c, 'folder_delete', found.name);
    return c.json({});
  });

  app.get('/api/events', (c) => { admin(c); return c.json(store.events(200)); });
}
