/** Copying the database out, and putting a copy back. */
import { copyFileSync, existsSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** Safe while the server runs: SQLite writes a consistent copy. */
export function backup(database: string, target: string): void {
  if (!existsSync(database)) throw new Error(`There is no database at ${database}`);
  if (existsSync(target)) throw new Error(`${target} already exists`);
  const db = new DatabaseSync(database);
  try {
    db.exec('PRAGMA busy_timeout = 10000');
    db.prepare('VACUUM INTO ?').run(target);
  } finally {
    db.close();
  }
}

/** Puts a backup in place. The database it replaces is kept beside it; its new name is returned. */
export function restore(source: string, database: string): string | null {
  check(source);
  if (!existsSync(database)) {
    copyFileSync(source, database);
    return null;
  }
  settle(database);
  let kept = `${database}.before-restore`;
  for (let n = 2; existsSync(kept); n++) kept = `${database}.before-restore.${n}`;
  renameSync(database, kept);
  // left-over journal files belong to the old database, and go with it
  for (const end of ['-wal', '-shm']) if (existsSync(database + end)) renameSync(database + end, kept + end);
  copyFileSync(source, database);
  return kept;
}

function check(source: string) {
  if (!existsSync(source)) throw new Error(`There is no file at ${source}`);
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    const sound = db.prepare('PRAGMA quick_check').get()!.quick_check === 'ok';
    if (!sound || !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()) throw new Error();
  } catch {
    throw new Error(`${source} is not a Sanad backup`);
  } finally {
    db.close();
  }
}

/** Folds the journal into the database, which works only when no other program has it open. */
function settle(database: string) {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(database);
    db.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = DELETE');
  } catch (error) {
    if (/locked|busy/i.test((error as Error).message)) throw new Error('The database is in use: stop the server first');
    // a damaged database is a reason to restore, not to stop
  } finally {
    db?.close();
  }
}
