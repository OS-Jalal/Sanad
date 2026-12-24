import { DatabaseSync } from 'node:sqlite';
import type { Doc, Store, User } from './store.ts';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, password TEXT NOT NULL, editor INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, added INTEGER NOT NULL, by TEXT NOT NULL, pages TEXT NOT NULL, file BLOB NOT NULL);
`;
type Row = Record<string, unknown>;
const toUser = (row: Row | undefined): User | null => (row ? { id: Number(row.id), name: String(row.name), password: String(row.password), editor: Boolean(row.editor) } : null);

export class SqliteStore implements Store {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }
  close() { this.db.close(); }
  user(name: string) { return toUser(this.db.prepare('SELECT * FROM users WHERE name = ?').get(name)); }
  users() { return this.db.prepare('SELECT * FROM users ORDER BY name').all().map((row) => toUser(row)!); }
  /** Creates a user or gives an existing one a new password, which also ends their sessions. */
  saveUser(name: string, password: string, editor: boolean) {
    this.db.prepare('INSERT INTO users (name, password, editor) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET password = excluded.password, editor = excluded.editor').run(name, password, Number(editor));
    this.db.prepare('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE name = ?)').run(name);
  }
  deleteUser(name: string) { return this.db.prepare('DELETE FROM users WHERE name = ?').run(name).changes > 0; }
  addSession(hash: string, userId: number, expires: number) {
    this.db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    this.db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash, userId, expires);
  }
  session(hash: string, now: number) {
    return toUser(this.db.prepare('SELECT users.* FROM sessions JOIN users ON users.id = user_id WHERE hash = ? AND expires > ?').get(hash, now));
  }
  dropSession(hash: string) { this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash); }
  documents(): Doc[] {
    return this.db.prepare('SELECT id, name, size, added, by, pages FROM documents ORDER BY added').all().map((row) => ({
      id: String(row.id), name: String(row.name), size: Number(row.size), added: Number(row.added), by: String(row.by), pages: JSON.parse(String(row.pages)) as string[],
    }));
  }
  addDocument(doc: Doc, file: Uint8Array) {
    this.db.prepare('INSERT INTO documents VALUES (?, ?, ?, ?, ?, ?, ?)').run(doc.id, doc.name, doc.size, doc.added, doc.by, JSON.stringify(doc.pages), file);
  }
  file(id: string) { return (this.db.prepare('SELECT file FROM documents WHERE id = ?').get(id)?.file as Uint8Array | undefined) ?? null; }
  deleteDocument(id: string) { return this.db.prepare('DELETE FROM documents WHERE id = ?').run(id).changes > 0; }
}
