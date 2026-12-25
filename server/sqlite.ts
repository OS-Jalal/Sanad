import { DatabaseSync } from 'node:sqlite';
import { migrate } from './migrate.ts';
import { KEPT_EVENTS, PUBLIC, type Activity, type Doc, type Folder, type Role, type Store, type User } from './store.ts';

type Row = Record<string, unknown>;
const toUser = (row: Row | undefined): User | null => (row ? { id: Number(row.id), name: String(row.name), password: String(row.password), role: row.role as Role, active: Boolean(row.active) } : null);

export class SqliteStore implements Store {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    migrate(this.db, path);
  }
  close() { this.db.close(); }
  user(name: string) { return toUser(this.db.prepare('SELECT * FROM users WHERE name = ?').get(name)); }
  users() { return this.db.prepare('SELECT * FROM users ORDER BY name').all().map((row) => toUser(row)!); }
  saveUser(name: string, password: string, role: Role) {
    this.db.prepare('INSERT INTO users (name, password, role) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET password = excluded.password, role = excluded.role, active = 1').run(name, password, role);
    const user = this.user(name)!;
    this.dropSessions(user.id);
    return user;
  }
  updateUser(id: number, change: Partial<Pick<User, 'password' | 'role' | 'active'>>) {
    const { password = null, role = null, active } = change;
    return this.db.prepare('UPDATE users SET password = coalesce(?, password), role = coalesce(?, role), active = coalesce(?, active) WHERE id = ?')
      .run(password, role, active === undefined ? null : Number(active), id).changes > 0;
  }
  deleteUser(name: string) { return this.db.prepare('DELETE FROM users WHERE name = ?').run(name).changes > 0; }
  addSession(hash: string, userId: number, expires: number) {
    this.db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    this.db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash, userId, expires);
  }
  session(hash: string, now: number) {
    return toUser(this.db.prepare('SELECT users.* FROM sessions JOIN users ON users.id = user_id WHERE hash = ? AND expires > ? AND active = 1').get(hash, now));
  }
  dropSession(hash: string) { this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash); }
  dropSessions(userId: number, except = '') { this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND hash <> ?').run(userId, except); }
  folders(): Folder[] {
    const members = this.db.prepare('SELECT * FROM members ORDER BY user_id').all();
    return this.db.prepare('SELECT * FROM folders ORDER BY id <> ?, rowid').all(PUBLIC.id).map((row) => ({
      id: String(row.id), name: String(row.name), everyone: Boolean(row.everyone), members: members.filter((m) => m.folder_id === row.id).map((m) => Number(m.user_id)),
    }));
  }
  saveFolder({ id, name, everyone, members }: Folder) {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('INSERT INTO folders VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, everyone = excluded.everyone').run(id, name, Number(everyone));
      this.db.prepare('DELETE FROM members WHERE folder_id = ?').run(id);
      const add = this.db.prepare('INSERT INTO members VALUES (?, ?)');
      for (const member of members) add.run(id, member);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  deleteFolder(id: string) { return id !== PUBLIC.id && this.db.prepare('DELETE FROM folders WHERE id = ?').run(id).changes > 0; }
  documents(): Doc[] {
    return this.db.prepare('SELECT id, name, size, added, by, pages, folder FROM documents ORDER BY added').all().map((row) => ({
      id: String(row.id), name: String(row.name), size: Number(row.size), added: Number(row.added), by: String(row.by), pages: JSON.parse(String(row.pages)) as string[], folder: String(row.folder),
    }));
  }
  addDocument(doc: Doc, file: Uint8Array) {
    this.db.prepare('INSERT INTO documents (id, name, size, added, by, pages, file, folder) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(doc.id, doc.name, doc.size, doc.added, doc.by, JSON.stringify(doc.pages), file, doc.folder);
  }
  moveDocument(id: string, folder: string) { this.db.prepare('UPDATE documents SET folder = ? WHERE id = ?').run(folder, id); }
  file(id: string) { return (this.db.prepare('SELECT file FROM documents WHERE id = ?').get(id)?.file as Uint8Array | undefined) ?? null; }
  deleteDocument(id: string) { return this.db.prepare('DELETE FROM documents WHERE id = ?').run(id).changes > 0; }
  record({ at, user, action, target }: Activity) {
    const { lastInsertRowid } = this.db.prepare('INSERT INTO events (at, user, action, target) VALUES (?, ?, ?, ?)').run(at, user, action, target);
    this.db.prepare('DELETE FROM events WHERE id <= ?').run(Number(lastInsertRowid) - KEPT_EVENTS);
  }
  events(limit: number): Activity[] {
    return this.db.prepare('SELECT at, user, action, target FROM events ORDER BY id DESC LIMIT ?').all(limit).map((r) => ({ at: Number(r.at), user: String(r.user), action: String(r.action), target: String(r.target) }));
  }
}
