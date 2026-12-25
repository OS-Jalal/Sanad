import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type Doc, type Store } from '../server/store.ts';

const temp = () => join(mkdtempSync(join(tmpdir(), 'sanad-')), 'test.db');
const doc = (id: string, folder = 'public'): Doc => ({ id, name: `${id}.txt`, size: 1, added: 1, by: 'a', pages: ['متن'], folder, tags: [], hash: '', ocr: false });

test('a version 1.0 database is upgraded once, with a backup', () => {
  const path = temp();
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, password TEXT NOT NULL, editor INTEGER NOT NULL);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, added INTEGER NOT NULL, by TEXT NOT NULL, pages TEXT NOT NULL, file BLOB NOT NULL);
    INSERT INTO users VALUES (1, 'sara', 'h1', 1), (2, 'reza', 'h2', 0);
    INSERT INTO sessions VALUES ('token', 2, 9999999999999);
    INSERT INTO documents VALUES ('d', 'a.txt', 3, 4, 'sara', '["متن"]', x'010203');
  `);
  old.close();
  const check = () => {
    const store = new SqliteStore(path);
    assert.deepEqual(store.users().map((u) => [u.name, u.role, u.active, u.password]), [['reza', 'reader', true, 'h2'], ['sara', 'editor', true, 'h1']]);
    assert.deepEqual(store.documents().map((d) => [d.id, d.folder, d.pages]), [['d', 'public', ['متن']]]);
    assert.deepEqual([...store.file('d')!], [1, 2, 3]);
    assert.equal(store.session('token', 1)?.name, 'reza');
    store.close();
  };
  check();
  const made = statSync(`${path}.v0.bak`).mtimeMs;
  check();
  assert.equal(statSync(`${path}.v0.bak`).mtimeMs, made);
});
test('an earlier backup neither stops the upgrade nor is overwritten', () => {
  const path = temp();
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, password TEXT NOT NULL, editor INTEGER NOT NULL);
    CREATE TABLE documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, added INTEGER NOT NULL, by TEXT NOT NULL, pages TEXT NOT NULL, file BLOB NOT NULL);
    INSERT INTO users VALUES (1, 'sara', 'h1', 1);
  `);
  old.close();
  writeFileSync(`${path}.v0.bak`, 'earlier');
  const store = new SqliteStore(path);
  assert.equal(store.users().length, 1);
  store.close();
  assert.equal(readFileSync(`${path}.v0.bak`, 'utf8'), 'earlier');
  assert.ok(statSync(`${path}.v0.bak.2`).size > 0);
});
test('a version 2.0-team database gains the new columns and file fingerprints', () => {
  const path = temp();
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE folders (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, everyone INTEGER NOT NULL);
    CREATE TABLE documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, added INTEGER NOT NULL, by TEXT NOT NULL, pages TEXT NOT NULL, file BLOB NOT NULL, folder TEXT NOT NULL DEFAULT 'public');
    INSERT INTO folders VALUES ('public', 'همگانی', 1);
    INSERT INTO documents VALUES ('d', 'a.txt', 3, 4, 'sara', '["متن"]', x'616263', 'public');
    PRAGMA user_version = 1;
  `);
  old.close();
  const store = new SqliteStore(path);
  assert.deepEqual(store.documents().map((d) => [d.tags, d.ocr, d.hash.slice(0, 8)]), [[[], false, 'ba7816bf']]);
  store.close();
  assert.ok(statSync(`${path}.v1.bak`).size > 0);
});
test('a version 2 database gains calendar links', () => {
  const path = temp();
  new SqliteStore(path).close();
  const old = new DatabaseSync(path);
  old.exec('DROP TABLE feeds; PRAGMA user_version = 2');
  old.close();
  const store = new SqliteStore(path);
  assert.equal(store.feedUser('x'), null);
  store.close();
  assert.ok(statSync(`${path}.v2.bak`).size > 0);
});
test('a new database has no backup', () => {
  const path = temp();
  new SqliteStore(path).close();
  assert.throws(() => statSync(`${path}.v0.bak`));
});

for (const [kind, make] of Object.entries<() => Store>({ memory: () => new MemoryStore(), sqlite: () => new SqliteStore(temp()) })) {
  test(`${kind}: folders, users and events`, () => {
    const store = make();
    const sara = store.saveUser('sara', 'h', 'admin');
    const reza = store.saveUser('reza', 'h', 'reader');
    store.saveFolder({ id: 'f', name: 'مالی', everyone: false, members: [reza.id] });
    assert.deepEqual(store.folders().map((f) => [f.id, f.everyone, f.members]), [['public', true, []], ['f', false, [reza.id]]]);
    store.addDocument(doc('d'), new Uint8Array());
    store.updateDocument('d', { folder: 'f', name: 'n', tags: ['t'] });
    assert.deepEqual([store.documents()[0]!.name, store.documents()[0]!.tags], ['n', ['t']]);
    store.saveVectors('d', 'm', [[1, 0]]);
    assert.deepEqual([store.vectors('d', 'm'), store.vectors('d', 'other')], [[[1, 0]], null]);
    store.addHistory(reza.id, 'q', 1);
    assert.deepEqual(store.history(reza.id), [{ question: 'q', at: 1 }]);
    assert.equal(store.documents()[0]!.folder, 'f');
    assert.equal(store.deleteFolder('public'), false);
    store.deleteDocument('d');
    assert.equal(store.vectors('d', 'm'), null);
    assert.equal(store.deleteFolder('f'), true);

    store.addSession('one', reza.id, 10);
    store.addSession('two', reza.id, 10);
    store.dropSessions(reza.id, 'two');
    assert.deepEqual([store.session('one', 1), store.session('two', 1)?.name], [null, 'reza']);
    assert.equal(store.updateUser(reza.id, { active: false }), true);
    assert.equal(store.session('two', 1), null);
    assert.equal(store.updateUser(99, { active: false }), false);
    assert.equal(store.saveUser('reza', 'new', 'editor').active, true);
    assert.deepEqual(store.users().map((u) => [u.name, u.role]), [['reza', 'editor'], [sara.name, 'admin']]);

    store.record({ at: 1, user: 'sara', action: 'a', target: 'x' });
    store.record({ at: 2, user: 'sara', action: 'b', target: 'y' });
    assert.deepEqual(store.events(10).map((e) => e.action), ['b', 'a']);
  });
}
