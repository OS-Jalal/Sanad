import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { readPage, type Item } from '../core/layout.ts';
import { SAMPLES } from '../core/samples.ts';
import { normalize } from '../core/text.ts';
import { parseInWorker } from '../server/parse.ts';

const bytes = (text: string) => new Uint8Array(Buffer.from(text));
const docx = (body: string) => zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${body}</w:body></w:document>`) });

test('a Persian PDF reads as it was written', async () => {
  const pages = await parseInWorker('a.pdf', new Uint8Array(readFileSync(new URL('./files/contract.pdf', import.meta.url))));
  // some fonts draw «می‌کند» without any gap, so spaces are not compared
  const lines = (text: string) => text.split('\n').map((line) => normalize(line).replace(/ /g, '')).filter(Boolean);
  assert.ok(pages[0]!.includes('سه ماه نخست، دوره'));
  assert.deepEqual(pages.flatMap(lines), lines(SAMPLES[0]!.text.replace('\f', '\n')));
  assert.equal(pages.length, 2);
});

/** Lays text out from left to right as drawn, one item for each part. */
const drawn = (...parts: string[]): Item[] => {
  let x = 0;
  return parts.map((str) => { const item = { str, transform: [10, 0, 0, 10, x, 100], width: str.length * 5, height: 10 }; x += item.width; return item; });
};
test('numbers and Latin words keep their direction inside a Persian line', () => {
  assert.equal(readPage(drawn('است', ' ', 'React', ' ', '19', ' ', 'نسخه')), 'نسخه React 19 است');
  assert.equal(readPage(drawn('تاریخ', ' ', '1406', '/', '01', '/', '31', ' ', 'در')), 'در 1406/01/31 تاریخ');
  assert.equal(readPage(drawn('۳۴', ' ', '۱۲', ' ', 'عدد')), 'عدد ۱۲ ۳۴');
  assert.equal(readPage(drawn('(', 'VPN', ')', ' ', 'شبکه')), 'شبکه (VPN)');
  assert.equal(readPage(drawn('The', ' ', 'word', ' ', 'سلام', ' ', 'means hello')), 'The word سلام means hello');
});

test('Word files: paragraphs, pages, entities, and no deleted text', async () => {
  const body = '<w:p><w:r><w:t>ماده ۱: </w:t></w:r><w:r><w:t xml:space="preserve">الف &amp; ب</w:t></w:r><w:del><w:r><w:delText>حذف شده</w:delText></w:r></w:del></w:p><w:p><w:r><w:br w:type="page"/><w:t>صفحه دو &#x6F1;</w:t></w:r></w:p>';
  assert.deepEqual(await parseInWorker('a.docx', docx(body)), ['ماده ۱: الف & ب\n', 'صفحه دو ۱\n']);
});
test('old Windows text files', async () => {
  assert.deepEqual(await parseInWorker('a.txt', Uint8Array.from([0xd3, 0xe1, 0xc7, 0xe3])), ['سلام']);
});

const BAD: [string, string, Uint8Array, string][] = [
  ['a program', 'a.exe', bytes('MZ'), 'type'],
  ['a file with a false name', 'a.pdf', bytes('<html>'), 'type'],
  ['a broken PDF', 'a.pdf', bytes('%PDF-1.4 nothing'), 'damaged'],
  ['a zip that is not Word', 'a.docx', zipSync({ 'x.txt': strToU8('x') }), 'damaged'],
  ['a broken zip', 'a.docx', bytes('PK\u0003\u0004xx'), 'damaged'],
  ['an empty text', 'a.txt', bytes(' \n '), 'no_text'],
  ['a binary called txt', 'a.txt', bytes('ab\0cd'), 'type'],
  ['a Word file that unpacks to 70 MB', 'a.docx', docx(`<w:p><w:r><w:t>${'a'.repeat(70 * 1024 * 1024)}</w:t></w:r></w:p>`), 'too_long'],
];
for (const [name, file, data, code] of BAD) test(`refuses ${name}`, () => assert.rejects(parseInWorker(file, data), { message: code }));
test('a file that takes too long is stopped', () => assert.rejects(parseInWorker('a.docx', docx('<w:p>'.repeat(10)), 0), { message: 'too_long' }));
