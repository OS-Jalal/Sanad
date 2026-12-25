import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseFile } from '../core/parse.ts';
import { makeApp } from '../server/app.ts';
import { checkPassword, hashPassword } from '../server/password.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type Store } from '../server/store.ts';

const origin = 'https://sanad.test';
const password = 'a long test password';
const hash = await hashPassword(password);
const stores: Record<string, () => Store> = {
  memory: () => new MemoryStore(),
  sqlite: () => new SqliteStore(join(mkdtempSync(join(tmpdir(), 'sanad-')), 'test.db')),
};

/** An admin, an editor, a member and an outsider, and a way to act as any of them. */
function start(store: Store = stores.memory!()) {
  const ids = Object.fromEntries((['admin', 'editor', 'member', 'outsider'] as const).map((name) => [name, store.saveUser(name, hash, name === 'admin' || name === 'editor' ? name : 'reader').id]));
  const app = makeApp({
    store, checkPassword, hashPassword, origin, secure: true,
    parse: (name, bytes) => parseFile(name, bytes, async () => []),
    client: (request) => request.headers.get('x-test-ip') ?? 'local',
  });
  async function as(name?: string, secret = password, ip = 'local') {
    let cookie = '';
    const call = async (method: string, path: string, body?: unknown) => {
      const form = body instanceof FormData;
      const response = await app.request(path, { method, body: body === undefined ? undefined : form ? body : JSON.stringify(body), headers: { Origin: origin, Cookie: cookie, 'x-test-ip': ip, ...(!form && { 'Content-Type': 'application/json' }) } });
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return response;
    };
    const json = async <T = any>(method: string, path: string, body?: unknown) => (await call(method, path, body)).json() as Promise<T>;
    const login = name ? (await call('POST', '/api/login', { name, password: secret })).status : 0;
    const upload = (file: string, text: string, folder?: string) => {
      const form = new FormData();
      form.set('file', new File([text], file));
      if (folder) form.set('folder', folder);
      return call('POST', '/api/documents', form);
    };
    return { call, json, upload, login };
  }
  return { as, ids, store };
}
const answer = async (response: Response) => [response.status, await response.json()];

test('guessing is stopped for one address without locking the person out elsewhere', async () => {
  const { as } = start();
  for (let i = 0; i < 5; i++) assert.equal((await as('editor', 'wrong password', 'thief')).login, 401);
  assert.equal((await as('editor', password, 'thief')).login, 429);
  assert.equal((await as('editor', password, 'office')).login, 200);
});
test('one address cannot try many names without end', async () => {
  const { as } = start();
  for (let i = 0; i < 30; i++) assert.equal((await as(`name${i}`, 'wrong password', 'thief')).login, 401);
  assert.equal((await as('editor', password, 'thief')).login, 429);
});
test('when visitors cannot be told apart, strangers cannot lock everyone out', async () => {
  const { as } = start();
  for (let i = 0; i < 35; i++) assert.equal((await as(`name${i}`, 'wrong password', '')).login, 401);
  assert.equal((await as('editor', password, '')).login, 200);
});
test('changing the own password ends the other sessions only', async () => {
  const { as } = start();
  const [one, two] = [await as('member'), await as('member')];
  assert.equal((await one.call('POST', '/api/password', { current: 'wrong password', password: 'another long one' })).status, 401);
  assert.equal((await one.call('POST', '/api/password', { current: password, password: 'short' })).status, 400);
  assert.equal((await one.call('POST', '/api/password', { current: password, password: 'another long one' })).status, 200);
  assert.deepEqual([(await one.call('GET', '/api/me')).status, (await two.call('GET', '/api/me')).status], [200, 401]);
  assert.equal((await as('member', 'another long one')).login, 200);
});

for (const [kind, make] of Object.entries(stores)) {
  test(`${kind}: a restricted folder shows nothing to others`, async () => {
    const { as, ids } = start(make());
    const admin = await as('admin');
    const folder = await admin.json('POST', '/api/folders', { name: 'مالی', everyone: false, members: [ids.member] });
    const made = await admin.upload('راز.txt', 'ماده ۱: حقوق مدیر ۹۰ میلیون تومان تا ۱ بهمن ۱۴۰۵ است.', folder.id);
    assert.equal(made.status, 201);
    const { id } = await made.json() as { id: string };

    const outsider = await as('outsider');
    assert.deepEqual(await outsider.json('GET', '/api/documents'), []);
    assert.deepEqual((await outsider.json('GET', '/api/folders')).map((f: { id: string }) => f.id), ['public']);
    for (const path of [`/api/documents/${id}`, `/api/documents/${id}/file`, `/api/compare?before=${id}&after=${id}`]) assert.deepEqual(await answer(await outsider.call('GET', path)), [404, { error: 'gone' }], path);
    for (const body of [{ question: 'حقوق مدیر' }, { question: 'حقوق مدیر', docs: [id] }]) assert.deepEqual((await outsider.json('POST', '/api/ask', body)).hits, []);
    assert.deepEqual(await outsider.json('GET', '/api/facts'), []);
    assert.doesNotMatch(await (await outsider.call('GET', '/api/calendar.ics')).text(), /VEVENT/);
    const editor = await as('editor');
    assert.equal((await editor.call('DELETE', `/api/documents/${id}`)).status, 404);
    assert.equal((await editor.upload('x.txt', 'متن تازه', folder.id)).status, 404);

    for (const who of ['member', 'admin']) {
      const user = await as(who);
      assert.equal((await user.json('GET', '/api/documents')).length, 1, who);
      assert.equal((await user.json('POST', '/api/ask', { question: 'حقوق مدیر' })).hits.length, 1, who);
      assert.match(await (await user.call('GET', '/api/calendar.ics')).text(), /VEVENT/);
    }
  });
}

test('documents move between folders, by those who see both', async () => {
  const { as, ids } = start();
  const admin = await as('admin');
  const folder = await admin.json('POST', '/api/folders', { name: 'مالی', everyone: false, members: [ids.member] });
  const { id } = await (await admin.upload('a.txt', 'متن سند')).json() as { id: string };
  const editor = await as('editor');
  assert.equal((await editor.call('PATCH', `/api/documents/${id}`, { folder: folder.id })).status, 404);
  assert.equal((await (await as('member')).call('PATCH', `/api/documents/${id}`, { folder: 'public' })).status, 403);
  assert.equal((await admin.json('PATCH', `/api/documents/${id}`, { folder: folder.id })).folder, folder.id);
  assert.deepEqual(await editor.json('GET', '/api/documents'), []);
});
test('folder rules', async () => {
  const { as, ids } = start();
  const admin = await as('admin');
  const body = { name: 'مالی', everyone: false, members: [ids.member] };
  const folder = await admin.json('POST', '/api/folders', body);
  assert.deepEqual(folder, { id: folder.id, ...body });
  assert.deepEqual(await answer(await admin.call('POST', '/api/folders', body)), [409, { error: 'exists' }]);
  assert.equal((await admin.call('POST', '/api/folders', { ...body, name: 'دیگر', members: [999] })).status, 400);
  assert.deepEqual(await answer(await admin.call('DELETE', '/api/folders/public')), [409, { error: 'public' }]);
  assert.deepEqual(await answer(await admin.call('PATCH', '/api/folders/public', { ...body, name: 'x' })), [409, { error: 'public' }]);
  assert.equal((await admin.json('PATCH', `/api/folders/${folder.id}`, { ...body, everyone: true })).everyone, true);
  const { id } = await (await admin.upload('a.txt', 'متن سند', folder.id)).json() as { id: string };
  assert.deepEqual(await answer(await admin.call('DELETE', `/api/folders/${folder.id}`)), [409, { error: 'not_empty' }]);
  await admin.call('DELETE', `/api/documents/${id}`);
  assert.equal((await admin.call('DELETE', `/api/folders/${folder.id}`)).status, 200);
  const member = await as('member');
  assert.equal('members' in (await member.json('GET', '/api/folders'))[0], false);
});
test('only admins manage people, and cannot shut themselves out', async () => {
  const { as, ids } = start();
  for (const who of ['editor', 'member']) {
    const user = await as(who);
    for (const [method, path] of [['GET', '/api/users'], ['POST', '/api/users'], ['PATCH', '/api/users/1'], ['POST', '/api/folders'], ['DELETE', '/api/folders/public'], ['GET', '/api/events']] as const) {
      assert.deepEqual(await answer(await user.call(method, path, method === 'GET' ? undefined : {})), [403, { error: 'admins' }], `${who} ${method} ${path}`);
    }
  }
  const admin = await as('admin');
  assert.doesNotMatch(JSON.stringify(await admin.json('GET', '/api/users')), /password|:[0-9a-f]{64}/);
  const made = await admin.call('POST', '/api/users', { name: 'new', password, role: 'reader' });
  assert.equal(made.status, 201);
  const { id } = await made.json() as { id: number };
  assert.deepEqual(await answer(await admin.call('POST', '/api/users', { name: 'new', password, role: 'admin' })), [409, { error: 'exists' }]);
  const fresh = await as('new');
  assert.equal((await admin.call('PATCH', `/api/users/${id}`, { active: false })).status, 200);
  assert.equal((await fresh.call('GET', '/api/me')).status, 401);
  assert.equal((await as('new')).login, 401);
  await admin.call('PATCH', `/api/users/${id}`, { active: true, role: 'editor', password: 'a second password' });
  assert.equal((await (await as('new', 'a second password')).json('GET', '/api/me')).role, 'editor');
  for (const change of [{ role: 'reader' }, { active: false }]) assert.deepEqual(await answer(await admin.call('PATCH', `/api/users/${ids.admin}`, change)), [409, { error: 'self' }]);
  assert.equal((await admin.call('PATCH', '/api/users/999', { active: false })).status, 404);
  const actions = (await admin.json('GET', '/api/events')).map((e: { action: string; user: string }) => `${e.user} ${e.action}`);
  for (const action of ['admin user_add', 'admin user_change', 'new login']) assert.ok(actions.includes(action), action);
});
test('the activity log names what happened', async () => {
  const { as } = start();
  const admin = await as('admin');
  const folder = await admin.json('POST', '/api/folders', { name: 'مالی', everyone: true, members: [] });
  const { id } = await (await admin.upload('a.txt', 'متن سند')).json() as { id: string };
  await admin.call('PATCH', `/api/documents/${id}`, { folder: folder.id });
  await admin.call('DELETE', `/api/documents/${id}`);
  await admin.call('PATCH', `/api/folders/${folder.id}`, { name: 'اداری', everyone: true, members: [] });
  await admin.call('DELETE', `/api/folders/${folder.id}`);
  await admin.call('POST', '/api/password', { current: password, password: 'another long one' });
  const actions = (await admin.json('GET', '/api/events')).map((e: { action: string }) => e.action).reverse();
  assert.deepEqual(actions, ['login', 'folder_add', 'upload', 'move', 'delete', 'folder_change', 'folder_delete', 'password']);
});
