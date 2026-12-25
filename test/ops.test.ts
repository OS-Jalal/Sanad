import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseFile } from '../core/parse.ts';
import { makeApp } from '../server/app.ts';
import { backup, restore } from '../server/backup.ts';
import { checkPassword, hashPassword } from '../server/password.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type Store } from '../server/store.ts';

const origin = 'https://sanad.test';
const password = 'a long test password';
const hash = await hashPassword(password);
const temp = () => mkdtempSync(join(tmpdir(), 'sanad-'));
const stores: Record<string, () => Store> = { memory: () => new MemoryStore(), sqlite: () => new SqliteStore(join(temp(), 'test.db')) };

for (const [kind, make] of Object.entries(stores)) {
  test(`${kind}: the calendar link shows only what its owner sees, until it is taken back`, async () => {
    const store = make();
    const admin = store.saveUser('admin', hash, 'admin');
    const reader = store.saveUser('reader', hash, 'reader');
    const app = makeApp({ store, checkPassword, hashPassword, origin, secure: true, parse: (n, b) => parseFile(n, b, async () => []) });
    async function as(name: string) {
      let cookie = '';
      const call = async (method: string, path: string, body?: unknown) => {
        const form = body instanceof FormData;
        const response = await app.request(path, { method, body: body === undefined ? undefined : form ? body : JSON.stringify(body), headers: { Origin: origin, Cookie: cookie, ...(!form && { 'Content-Type': 'application/json' }) } });
        cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
        return response;
      };
      await call('POST', '/api/login', { name, password });
      return call;
    }
    const boss = await as('admin');
    const closed = await (await boss('POST', '/api/folders', { name: 'مالی', everyone: false, members: [] })).json() as { id: string };
    for (const [name, folder, text] of [['open.txt', 'public', 'مهلت ۱ بهمن ۱۴۰۵ است.'], ['secret.txt', closed.id, 'مهلت ۱ اسفند ۱۴۰۵ است.']]) {
      const form = new FormData();
      form.set('file', new File([text!], name!));
      form.set('folder', folder!);
      assert.equal((await boss('POST', '/api/documents', form)).status, 201);
    }
    const user = await as('reader');
    assert.deepEqual(await (await user('GET', '/api/feed')).json(), { active: false });
    const { url } = await (await user('POST', '/api/feed')).json() as { url: string };
    assert.match(url, /^https:\/\/sanad\.test\/feed\/[0-9a-f]{64}\.ics$/);
    const path = url.slice(origin.length);
    const feed = async (at = path) => app.request(at); // no cookie: calendar programs send none
    const first = await feed();
    assert.equal(first.status, 200);
    assert.match(first.headers.get('content-type')!, /^text\/calendar/);
    const text = await first.text();
    assert.ok(text.includes('open') && !text.includes('secret'));
    assert.equal((await feed('/feed/' + '0'.repeat(64) + '.ics')).status, 404);

    // a new link ends the old one
    const next = (await (await user('POST', '/api/feed')).json() as { url: string }).url.slice(origin.length);
    assert.deepEqual([(await feed()).status, (await feed(next)).status], [404, 200]);
    store.updateUser(reader.id, { active: false });
    assert.equal((await feed(next)).status, 404);
    store.updateUser(reader.id, { active: true });
    assert.equal((await boss('PATCH', `/api/users/${reader.id}`, { password: 'another long one' })).status, 200);
    assert.equal((await feed(next)).status, 404);
    const mine = (await (await boss('POST', '/api/feed')).json() as { url: string }).url.slice(origin.length);
    await boss('DELETE', '/api/feed');
    assert.equal((await feed(mine)).status, 404);
    store.setFeed(admin.id, 'x');
    store.saveUser('admin', hash, 'admin'); // a password set from the command line
    assert.equal(store.feedUser('x'), null);
  });
}

test('a backup taken while in use can be put back', () => {
  const dir = temp();
  const [live, copy] = [join(dir, 'sanad.db'), join(dir, 'copy.db')];
  const store = new SqliteStore(live);
  store.saveUser('sara', hash, 'admin');
  backup(live, copy);
  assert.throws(() => backup(live, copy), /exists/);
  assert.throws(() => restore(copy, live), /stop the server/);
  store.saveUser('later', hash, 'reader');
  store.close();
  const kept = restore(copy, live);
  const back = new SqliteStore(live);
  assert.deepEqual(back.users().map((u) => u.name), ['sara']);
  back.close();
  const old = new SqliteStore(kept!);
  assert.deepEqual(old.users().map((u) => u.name), ['later', 'sara']);
  old.close();
});
test('a file that is not a Sanad backup changes nothing', () => {
  const dir = temp();
  const [live, wrong] = [join(dir, 'sanad.db'), join(dir, 'wrong.db')];
  new SqliteStore(live).close();
  writeFileSync(wrong, 'not a database');
  const before = readdirSync(dir).sort();
  assert.throws(() => restore(wrong, live));
  assert.throws(() => restore(join(dir, 'missing.db'), live));
  assert.deepEqual(readdirSync(dir).sort(), before);
  assert.throws(() => backup(join(dir, 'none.db'), join(dir, 'x.db')));
  assert.ok(!existsSync(join(dir, 'none.db')));
});
