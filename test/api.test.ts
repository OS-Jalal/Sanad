import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Model } from '../core/answer.ts';
import { parseFile } from '../core/parse.ts';
import { SAMPLES } from '../core/samples.ts';
import { makeApp } from '../server/app.ts';
import { checkPassword, hashPassword } from '../server/password.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type Store } from '../server/store.ts';

const origin = 'https://sanad.test';
const password = 'a long test password';
const hash = await hashPassword(password);
const parse = (name: string, bytes: Uint8Array) => parseFile(name, bytes, async () => []);

function start(store: Store, model: Model | null = null) {
  const app = makeApp({ store, parse, checkPassword, model, origin, secure: true });
  return async (name?: string) => {
    let cookie = '';
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const form = body instanceof FormData;
      const response = await app.request(path, { method, body: body === undefined ? undefined : form ? body : JSON.stringify(body), headers: { Origin: origin, Cookie: cookie, ...(!form && { 'Content-Type': 'application/json' }), ...headers } });
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return response;
    };
    const upload = (file: string, text: string) => { const form = new FormData(); form.set('file', new File([text], file)); return call('POST', '/api/documents', form); };
    if (name) assert.equal((await call('POST', '/api/login', { name, password })).status, 200);
    return { call, upload, cookie: () => cookie };
  };
}
const stores: Record<string, () => Store> = {
  memory: () => new MemoryStore([{ id: 1, name: 'editor', password: hash, role: 'editor', active: true }, { id: 2, name: 'reader', password: hash, role: 'reader', active: true }]),
  sqlite: () => {
    const store = new SqliteStore(join(mkdtempSync(join(tmpdir(), 'sanad-')), 'test.db'));
    store.saveUser('editor', hash, 'editor');
    store.saveUser('reader', hash, 'reader');
    return store;
  },
};

for (const [kind, make] of Object.entries(stores)) {
  test(`${kind}: the life of a document`, async () => {
    const store = make();
    const { call, upload } = await start(store)('editor');
    const ids: string[] = [];
    for (const s of SAMPLES) {
      const made = await upload(s.name, s.text);
      assert.equal(made.status, 201);
      ids.push(((await made.json()) as { id: string }).id);
    }
    const list = await (await call('GET', '/api/documents')).json() as { name: string; pages: number; clauses: number }[];
    assert.deepEqual([list.length, list[0]!.pages, list[0]!.clauses], [4, 2, 10]);
    const asked = await (await call('POST', '/api/ask', { question: 'چند روز مرخصی دارم؟' })).json() as { hits: { label: string; name: string }[]; statements: null };
    assert.deepEqual([asked.hits[0]!.label, asked.hits[0]!.name, asked.statements], ['ماده ۵', SAMPLES[0]!.name, null]);
    const rows = await (await call('GET', `/api/compare?before=${ids[1]}&after=${ids[2]}`)).json() as { kind: string }[];
    assert.equal(rows.filter((r) => r.kind === 'added').length, 1);
    assert.match(await (await call('GET', '/api/calendar.ics')).text(), /DTSTART;VALUE=DATE:20270421/);
    const file = await call('GET', `/api/documents/${ids[0]}/file`);
    assert.equal(await file.text(), SAMPLES[0]!.text);
    assert.match(file.headers.get('content-disposition')!, /^attachment/);
    // a restart finds everything again
    const again = await start(store)('reader');
    assert.equal((await (await again.call('GET', '/api/documents')).json() as unknown[]).length, 4);
    assert.equal((await call('DELETE', `/api/documents/${ids[0]}`)).status, 200);
    assert.equal((await call('GET', `/api/documents/${ids[0]}`)).status, 404);
    assert.equal(store.documents().length, 3);
  });

  test(`${kind}: signing in and out`, async () => {
    const { call, cookie } = await start(make())();
    assert.equal((await call('GET', '/api/documents')).status, 401);
    const login = await call('POST', '/api/login', { name: 'reader', password });
    assert.match(login.headers.get('set-cookie')!, /^__Host-sanad=[0-9a-f]{64}; Max-Age=\d+; Path=\/; HttpOnly; Secure; SameSite=Strict/);
    const old = cookie();
    assert.equal((await call('GET', '/api/me')).status, 200);
    await call('POST', '/api/logout');
    assert.equal((await call('GET', '/api/me', undefined, { Cookie: old })).status, 401);
  });
}

test('readers cannot add or delete', async () => {
  const visit = start(stores.memory!());
  const editor = await visit('editor');
  const { id } = await (await editor.upload('a.txt', 'ماده ۱: متن')).json() as { id: string };
  const reader = await visit('reader');
  assert.equal((await reader.upload('b.txt', 'متن دیگر')).status, 403);
  assert.equal((await reader.call('DELETE', `/api/documents/${id}`)).status, 403);
  assert.equal((await reader.call('GET', `/api/documents/${id}`)).status, 200);
});
test('requests from other sites are refused', async () => {
  const { call } = await start(stores.memory!())('editor');
  assert.equal((await call('DELETE', '/api/documents/x', undefined, { Origin: 'https://evil.test' })).status, 403);
  assert.equal((await call('POST', '/api/login', { name: 'editor', password }, { Origin: '' })).status, 403);
});
test('password guessing is stopped, also in parallel', async () => {
  const { call } = await start(stores.memory!())();
  const tries = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/login', { name: 'editor', password: 'wrong' })));
  assert.deepEqual(tries.map((r) => r.status).sort(), [401, 401, 401, 401, 401, 429, 429, 429]);
  assert.equal((await call('POST', '/api/login', { name: 'editor', password })).status, 429);
  assert.equal((await call('POST', '/api/login', { name: 'nobody', password: 'wrong' })).status, 401);
});
test('a new password ends old sessions', async () => {
  const store = stores.sqlite!() as SqliteStore;
  const { call } = await start(store)('reader');
  store.saveUser('reader', hash, 'reader');
  assert.equal((await call('GET', '/api/me')).status, 401);
});
test('bad input gets a clear error', async () => {
  const { call, upload } = await start(stores.memory!())('editor');
  for (const body of [{}, { question: 'x'.repeat(501) }, { question: 'سلام', docs: 'x' }, []]) assert.equal((await call('POST', '/api/ask', body)).status, 400);
  const wrong = await upload('a.exe', 'MZ');
  assert.deepEqual([wrong.status, await wrong.json()], [400, { error: 'type' }]);
  assert.equal((await call('GET', '/api/compare?before=x&after=y')).status, 404);
  assert.equal((await call('GET', '/api/nothing')).status, 404);
  const { name } = await (await upload('../../<b>\u0000.txt', 'متن سالم')).json() as { name: string };
  assert.ok(!/[/\\\0]/.test(name));
});
test('answers: checked quotes, one at a time, and passages when the model fails', async () => {
  let release = () => {};
  const replies = ['{"statements":[{"text":"۲۶ روز","quotes":[{"passage":1,"quote":"در هر سال ۲۶ روز کاری مرخصی"}]}]}', 'broken'];
  const model: Model = { name: 'fake', complete: () => new Promise((resolve) => { release = () => resolve(replies.shift()!); }) };
  const { call, upload } = await start(stores.memory!(), model)('editor');
  await upload(SAMPLES[0]!.name, SAMPLES[0]!.text);
  const ask = () => call('POST', '/api/ask', { question: 'چند روز مرخصی دارم؟' });
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20));
  const first = ask();
  await wait();
  assert.equal((await ask()).status, 429);
  release();
  assert.equal(((await (await first).json()) as { statements: { sources: unknown[] }[] }).statements[0]!.sources.length, 1);
  const second = ask();
  await wait();
  release();
  const failed = await (await second).json() as { error: string; hits: unknown[] };
  assert.ok(failed.error === 'model' && failed.hits.length > 0);
});
