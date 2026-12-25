/** Brings a database to the current layout. The version is kept in the database itself. */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { PUBLIC } from './store.ts';

const VERSION = 3;
const TABLES = `
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, everyone INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members (folder_id TEXT NOT NULL REFERENCES folders (id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE, PRIMARY KEY (folder_id, user_id));
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, added INTEGER NOT NULL, by TEXT NOT NULL, pages TEXT NOT NULL, file BLOB NOT NULL, folder TEXT NOT NULL DEFAULT 'public', tags TEXT NOT NULL DEFAULT '[]', hash TEXT NOT NULL DEFAULT '', ocr INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, user TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS history (user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE, question TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, question));
CREATE TABLE IF NOT EXISTS feeds (user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE, hash TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS vectors (doc_id TEXT PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE, model TEXT NOT NULL, data TEXT NOT NULL);
`;

export function migrate(db: DatabaseSync, path: string): void {
  const version = () => Number(db.prepare('PRAGMA user_version').get()!.user_version);
  if (version() > VERSION) throw new Error('This database was made by a newer Sanad');
  if (version() === VERSION) return;
  // 1.0 had no version number; its users table is how it is recognised
  const hasUsers = () => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get() !== undefined;
  if (hasUsers()) db.prepare('VACUUM INTO ?').run(unused(`${path}.v${version()}.bak`));
  db.exec('BEGIN IMMEDIATE');
  try {
    const from = version();
    if (from === VERSION) { db.exec('COMMIT'); return; } // another process upgraded it while we waited
    const existing = hasUsers();
    if (existing && from === 0) db.exec(`
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'reader';
      ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
      UPDATE users SET role = 'editor' WHERE editor = 1;
      ALTER TABLE users DROP COLUMN editor;
      ALTER TABLE documents ADD COLUMN folder TEXT NOT NULL DEFAULT 'public';
    `);
    if (existing && from < 2) db.exec(`
      ALTER TABLE documents ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE documents ADD COLUMN hash TEXT NOT NULL DEFAULT '';
      ALTER TABLE documents ADD COLUMN ocr INTEGER NOT NULL DEFAULT 0;
    `);
    db.exec(TABLES);
    db.prepare('INSERT OR IGNORE INTO folders VALUES (?, ?, 1)').run(PUBLIC.id, PUBLIC.name);
    // the fingerprint of each file, so the same one is not added twice; one file at a time, they can be large
    const set = db.prepare('UPDATE documents SET hash = ? WHERE id = ?');
    const read = db.prepare('SELECT file FROM documents WHERE id = ?');
    for (const { id } of db.prepare("SELECT id FROM documents WHERE hash = ''").all()) set.run(createHash('sha256').update(read.get(id!)!.file as Uint8Array).digest('hex'), id!);
    db.exec(`PRAGMA user_version = ${VERSION}; COMMIT`);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** A backup is never written over: an upgrade tried again gets its own. */
function unused(path: string): string {
  let free = path;
  for (let n = 2; existsSync(free); n++) free = `${path}.${n}`;
  return free;
}
