import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { FileError, parseFile } from '../core/parse.ts';
import { fuse, type Hit } from '../core/search.ts';
import { normalize } from '../core/text.ts';
import { makeApp, type Options } from '../server/app.ts';
import { embedder } from '../server/embed.ts';
import { findOcr } from '../server/ocr.ts';
import { checkPassword, hashPassword } from '../server/password.ts';
import { SqliteStore } from '../server/sqlite.ts';
import { MemoryStore, type Store } from '../server/store.ts';

const origin = 'https://sanad.test';
const password = 'a long test password';
const hash = await hashPassword(password);
const temp = () => mkdtempSync(join(tmpdir(), 'sanad-'));
const stores: Record<string, () => Store> = { memory: () => new MemoryStore(), sqlite: () => new SqliteStore(join(temp(), 'test.db')) };

function start(extra: Partial<Options> = {}, store: Store = new MemoryStore()) {
  const ids = Object.fromEntries((['admin', 'reader'] as const).map((name) => [name, store.user(name)?.id ?? store.saveUser(name, hash, name).id]));
  const app = makeApp({ store, checkPassword, origin, parse: (name, bytes) => parseFile(name, bytes, async () => ['']), ...extra });
  async function as(name: string) {
    let cookie = '';
    const call = async (method: string, path: string, body?: unknown) => {
      const form = body instanceof FormData;
      const response = await app.request(path, { method, body: body === undefined ? undefined : form ? body : JSON.stringify(body), headers: { Origin: origin, Cookie: cookie, ...(!form && { 'Content-Type': 'application/json' }) } });
      cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return response;
    };
    const json = async <T = any>(method: string, path: string, body?: unknown) => (await call(method, path, body)).json() as Promise<T>;
    await call('POST', '/api/login', { name, password });
    const upload = (file: string, content: string | Uint8Array, folder = 'public') => {
      const form = new FormData();
      form.set('file', new File([content as BlobPart], file));
      form.set('folder', folder);
      return call('POST', '/api/documents', form);
    };
    return { call, json, upload };
  }
  return { as, ids, store };
}
const answer = async (response: Response) => [response.status, await response.json()];

for (const [kind, make] of Object.entries(stores)) {
  test(`${kind}: the same file is not added twice, but a hidden one is not revealed`, async () => {
    const { as } = start({}, make());
    const admin = await as('admin');
    const closed = await admin.json('POST', '/api/folders', { name: 'مالی', everyone: false, members: [] });
    assert.equal((await admin.upload('a.txt', 'متن یکتا', closed.id)).status, 201);
    assert.deepEqual(await answer(await admin.upload('b.txt', 'متن یکتا')), [409, { error: 'duplicate' }]);
    const editor = await start({}, new MemoryStore()).as('admin');
    assert.equal((await editor.upload('a.txt', 'متن یکتا')).status, 201);
  });

  test(`${kind}: rename and tags`, async () => {
    const store = make();
    const { as } = start({}, store);
    const admin = await as('admin');
    const { id } = await (await admin.upload('a.txt', 'متن سند')).json() as { id: string };
    const changed = await admin.json('PATCH', `/api/documents/${id}`, { name: '../اجاره', tags: [' مالی ', 'مالی', 'دفتر'] });
    assert.deepEqual([changed.name, changed.tags], ['..اجاره.txt', ['مالی', 'دفتر']]);
    assert.equal((await admin.json('PATCH', `/api/documents/${id}`, { name: 'نو.TXT' })).name, 'نو.TXT');
    for (const body of [{}, { name: '///' }, { tags: Array(11).fill('x') }, { tags: ['x'.repeat(31)] }]) assert.equal((await admin.call('PATCH', `/api/documents/${id}`, body)).status, 400, JSON.stringify(body));
    assert.equal((await (await as('reader')).call('PATCH', `/api/documents/${id}`, { name: 'x' })).status, 403);
    // kept after a restart
    const again = await start({}, store).as('reader');
    assert.deepEqual((await again.json('GET', '/api/documents')).map((d: any) => [d.name, d.tags, d.ocr]), [['نو.TXT', ['مالی', 'دفتر'], false]]);
  });

  test(`${kind}: each person has their own recent questions`, async () => {
    const { as } = start({}, make());
    const [admin, reader] = [await as('admin'), await as('reader')];
    for (const question of ['اول چه', 'دوم چه', 'اول چه']) await admin.call('POST', '/api/ask', { question });
    assert.deepEqual((await admin.json('GET', '/api/history')).map((h: any) => h.question), ['اول چه', 'دوم چه']);
    assert.deepEqual(await reader.json('GET', '/api/history'), []);
    for (let i = 0; i < 55; i++) await reader.call('POST', '/api/ask', { question: `پرسش ${i}` });
    assert.equal((await reader.json('GET', '/api/history')).length, 50);
    await reader.call('DELETE', '/api/history');
    assert.deepEqual([(await reader.json('GET', '/api/history')).length, (await admin.json('GET', '/api/history')).length], [0, 2]);
  });
}

// a stand-in for a model: texts about pay point one way, texts about holidays another
const embed = { name: 'fake', embed: async (texts: string[]) => texts.map((t) => (/حقوق|دستمزد|پول/.test(t) ? [1, 0.1] : [0.1, 1])) };

test('meaning search finds what the words miss, only in folders the asker sees', async () => {
  const { as } = start({ embed });
  const admin = await as('admin');
  const closed = await admin.json('POST', '/api/folders', { name: 'مالی', everyone: false, members: [] });
  await admin.upload('a.txt', 'ماده ۱: دستمزد ۶۸ میلیون تومان است.', closed.id);
  await admin.upload('b.txt', 'ماده ۱: مرخصی ۲۶ روز است.');
  const ask = async (who: Awaited<ReturnType<typeof as>>) => (await who.json('POST', '/api/ask', { question: 'چقدر پول می‌گیرم' })).hits.map((h: any) => h.name);
  assert.equal((await ask(admin))[0], 'a.txt');
  assert.deepEqual(await ask(await as('reader')), ['b.txt']);
});
test('meaning search fills in after a restart and gives way when the model fails', async () => {
  const store = new SqliteStore(join(temp(), 'test.db'));
  await (await start({}, store).as('admin')).upload('a.txt', 'ماده ۱: دستمزد ۶۸ میلیون تومان است.');
  const { as } = start({ embed }, store);
  const admin = await as('admin');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal((await admin.json('POST', '/api/ask', { question: 'چقدر پول می‌گیرم' })).hits.length, 1);
  const errors: unknown[] = [];
  const broken = await start({ embed: { name: 'x', embed: async () => { throw new Error('down'); } }, log: (e) => errors.push(e) }).as('admin');
  assert.equal((await broken.upload('a.txt', 'ماده ۱: دستمزد ماهانه')).status, 201);
  assert.equal((await broken.json('POST', '/api/ask', { question: 'دستمزد' })).hits.length, 1);
  assert.ok(errors.length > 0);
});
test('the embedding client keeps the order of the texts and refuses a wrong answer', async () => {
  let reply = { data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] };
  let sent: unknown;
  const server = createServer((request, response) => {
    let text = '';
    request.on('data', (d) => { text += d; }).on('end', () => {
      sent = [request.url, request.headers.authorization, JSON.parse(text)];
      response.end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const model = embedder(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1/`, 'm', 'k');
  assert.deepEqual(await model.embed(['a', 'b']), [[1], [2]]);
  assert.deepEqual(sent, ['/v1/embeddings', 'Bearer k', { model: 'm', input: ['a', 'b'] }]);
  reply = { data: [{ index: 0, embedding: [1] }] };
  await assert.rejects(model.embed(['a', 'b']));
  server.close();
});
test('two rankings are merged by rank', () => {
  const hit = (doc: string, spans: [number, number][] = []): Hit => ({ doc, index: 0, label: null, page: 1, text: doc, score: 9, spans });
  assert.deepEqual(fuse([hit('a', [[0, 1]]), hit('b')], [hit('b'), hit('c'), hit('a')], 2).map((h) => [h.doc, h.spans.length]), [['b', 0], ['a', 1]]);
});

test('a scanned PDF is read by OCR, and keeps the old message without it', async () => {
  const pdf = '%PDF-1.4 scanned';
  const without = await start().as('admin');
  assert.deepEqual(await answer(await without.upload('s.pdf', pdf)), [400, { error: 'no_text' }]);
  const seen = await start({ ocr: async () => ['ماده ۱: متن خوانده‌شده'] }).as('admin');
  const made = await (await seen.upload('s.pdf', pdf)).json() as { ocr: boolean; clauses: number };
  assert.deepEqual([made.ocr, made.clauses], [true, 1]);
  const failing = await start({ ocr: async () => { throw new FileError('busy'); } }).as('admin');
  assert.deepEqual(await answer(await failing.upload('s.pdf', pdf)), [400, { error: 'busy' }]);
});

/** A PDF that holds only a picture of the first page of the sample contract, as a scanner would make it. */
function scan(): Uint8Array {
  const dir = temp();
  execFileSync('pdftoppm', ['-jpeg', '-r', '200', '-f', '1', '-l', '1', 'test/files/contract.pdf', join(dir, 'p')]);
  const jpg = readFileSync(join(dir, 'p-1.jpg'));
  let at = 2;
  while (jpg[at + 1]! < 0xc0 || jpg[at + 1]! > 0xc2) at += 2 + jpg.readUInt16BE(at + 2);
  const [height, width] = [jpg.readUInt16BE(at + 5), jpg.readUInt16BE(at + 7)];
  const draw = 'q 595 0 0 842 0 0 cm /I Do Q';
  const head = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>endobj\n5 0 obj<</Length ${draw.length}>>stream\n${draw}\nendstream endobj\n4 0 obj<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`;
  const file = join(dir, 'scan.pdf');
  writeFileSync(file, Buffer.concat([Buffer.from(head), jpg, Buffer.from('\nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')]));
  return new Uint8Array(readFileSync(file));
}
const ocr = await findOcr();
test('the installed OCR reads a Persian scan', { skip: !ocr && 'tesseract with Persian, or pdftoppm, is not installed' }, async () => {
  const pages = await ocr!(scan());
  assert.equal(pages.length, 1);
  assert.match(normalize(pages[0]!), /قرارداد/);
});
