import assert from 'node:assert/strict';
import test from 'node:test';
import { answer } from '../core/answer.ts';
import { clauses, passages } from '../core/clauses.ts';
import { compare, words } from '../core/compare.ts';
import { calendar, facts, fromJalali } from '../core/facts.ts';
import { SAMPLES } from '../core/samples.ts';
import { Index, locate } from '../core/search.ts';
import { normalize } from '../core/text.ts';

const sample = (i: number) => clauses(SAMPLES[i]!.text.split('\f'));
const index = new Index(SAMPLES.flatMap((s, i) => passages(String(i), sample(i))));
const cut = (text: string, [a, b]: [number, number]) => text.slice(a, b);

test('spelling variants become one', () => {
  assert.equal(normalize('كتاب‌هاي  ۱۲٣\n آيين‌نامهٔ'), 'کتاب های 123 ایین نامه');
});

test('clauses keep their name, parent and page', () => {
  const list = sample(0);
  assert.deepEqual(list.map((c) => c.label), [null, 'ماده ۱', 'ماده ۲', 'ماده ۳', 'ماده ۳، تبصره ۱', 'ماده ۳، تبصره ۲', 'ماده ۴', 'ماده ۵', 'ماده ۶', 'ماده ۷', 'ماده ۸']);
  assert.equal(list.find((c) => c.label === 'ماده ۴')!.page, 2);
  assert.deepEqual(clauses(['Article 2: Term\nOne year.\n3.1) Fee\n1405/02/03 است\nماده غذایی خوب']).map((c) => c.label), ['Article 2', 'Article 2، بند ۳.۱']);
  assert.deepEqual(clauses(['بدون بند', 'صفحه‌ی بعد']).map((c) => c.page), [1, 2]);
});

test('long clauses are cut without losing words', () => {
  const text = `ماده ۱: ${'جمله‌ای نسبتاً کوتاه است. '.repeat(200)}`;
  const parts = passages('x', clauses([text]));
  assert.ok(parts.length > 3 && parts.every((p) => p.text.length <= 910 && p.label === 'ماده ۱'));
  assert.equal(parts.map((p) => p.text).join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' ').trim());
  assert.ok(passages('x', clauses(['x'.repeat(5000)])).length > 3);
});

const QUESTIONS: [string, string, string][] = [
  ['چند روز مرخصی دارم؟', '0', 'ماده ۵'],
  ['جریمه‌ی فاش کردن اطلاعات محرمانه چقدر است؟', '0', 'ماده ۶'],
  ['حقوق کی پرداخت می‌شود؟', '0', 'ماده ۳'],
  ['کمک هزینه اینترنت دورکاری چقدر است', '3', 'ماده ۴'],
  ['اگر لپ‌تاپ گم شود چه کنم؟ گزارش گم شدن دستگاه', '3', 'ماده ۵'],
  ['بیمه آتش سوزی', '2', 'ماده ۸'],
];
for (const [question, doc, label] of QUESTIONS) {
  test(`finds: ${question}`, () => {
    const [first] = index.search(question);
    assert.deepEqual([first?.doc, first?.label], [doc, label]);
  });
}
test('search stays inside the chosen documents and marks the words as written', () => {
  const hits = index.search('فسخ قرارداد', { docs: ['1'] });
  assert.ok(hits.length && hits.every((h) => h.doc === '1'));
  assert.ok(hits[0]!.spans.some((s) => cut(hits[0]!.text, s) === 'فسخ'));
  assert.deepEqual(index.search('و در به'), []);
  assert.deepEqual(new Index([]).search('سلام'), []);
});

test('facts in Persian and English text', () => {
  const found = (text: string) => facts(text).map((f) => [f.type, cut(text, f.span), ...(f.date ? [f.date] : [])]);
  assert.deepEqual(found('از ۱ اردیبهشت ۱۴۰۶ تا ۱۴۰۷/۰۱/۳۱'), [['date', '۱ اردیبهشت ۱۴۰۶', '2027-04-21'], ['date', '۱۴۰۷/۰۱/۳۱', '2028-04-19']]);
  assert.deepEqual(found('ظرف مدت ۱۰ روز کاری، مبلغ ۱ میلیون و ۵۰۰ هزار تومان و ۰.۵ درصد جریمه'), [['duration', 'ظرف مدت ۱۰ روز کاری'], ['amount', '۱ میلیون و ۵۰۰ هزار تومان'], ['percent', '۰.۵ درصد']]);
  assert.deepEqual(found('Pay $1,200 within 30 days, by 2027-02-28.'), [['amount', '$1,200'], ['duration', 'within 30 days'], ['date', '2027-02-28', '2027-02-28']]);
  assert.deepEqual(found('شماره ۱۴۰۶/۱۳/۴۰ و 2027-02-30 و ماده ۱۲ و سه ماهی'), []);
});
test('Jalali dates agree with the platform calendar', () => {
  const format = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  for (let time = Date.UTC(2015, 0, 1); time < Date.UTC(2045, 0, 1); time += 86_400_000 * 11) {
    const part = Object.fromEntries(format.formatToParts(time).map((p) => [p.type, Number.parseInt(p.value, 10)]));
    assert.equal(fromJalali(part.year!, part.month!, part.day!), new Date(time).toISOString().slice(0, 10));
  }
  assert.equal(fromJalali(1403, 12, 30), '2025-03-20');
  assert.equal(fromJalali(1404, 12, 30), null);
});
test('calendar files are escaped and folded', () => {
  const ics = calendar([{ id: 'a', date: '2027-12-31', title: 'الف؛ ب, ج; د', note: `خط یک\nBEGIN:VEVENT ${'متن '.repeat(60)}` }], new Date(0));
  assert.ok(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.equal(ics.match(/^BEGIN:VEVENT/gm)?.length, 1);
  assert.match(ics, /DTEND;VALUE=DATE:20280101/);
});

test('comparison finds changed, added and removed clauses', () => {
  const rows = compare(sample(1), sample(2));
  const by = (kind: string) => rows.filter((r) => r.kind === kind).map((r) => ('after' in r ? r.after : r.before).label);
  assert.deepEqual(by('changed').filter(Boolean), ['ماده ۱', 'ماده ۳', 'ماده ۳، تبصره ۱', 'ماده ۵', 'ماده ۶']);
  assert.deepEqual(by('added'), ['ماده ۸']);
  assert.deepEqual(by('removed'), []);
  assert.deepEqual(compare(sample(2), sample(1)).filter((r) => r.kind === 'removed').map((r) => r.before.label), ['ماده ۸']);
  assert.ok(compare(sample(0), sample(0)).every((r) => r.kind === 'same'));
});
test('a moved clause is not shown as changed', () => {
  const list = clauses(['ماده ۱: الف ب پ ت\nماده ۲: ج چ ح خ']);
  assert.deepEqual(compare(list, [list[1]!, list[0]!]).map((r) => r.kind), ['same', 'same']);
});
test('word differences rebuild both texts', () => {
  const [a, b] = ['اجاره ۴۵ میلیون تومان است', 'اجاره‌ی تازه ۵۲ میلیون تومان است و بس'];
  const pieces = words(a, b);
  assert.equal(pieces.filter(([k]) => k !== 'added').map(([, t]) => t).join('').trim(), a);
  assert.equal(pieces.filter(([k]) => k !== 'removed').map(([, t]) => t).join('').trim(), b);
});

test('only quotes that are really in the text count', async () => {
  const hits = index.search('مرخصی');
  const model = (reply: unknown) => ({ name: 'x', complete: async () => `Sure! ${JSON.stringify(reply)} Done.` });
  const [real, wrong, elsewhere] = await answer(model({ statements: [
    { text: 'یک', quotes: [{ passage: 1, quote: 'در هر سال ۲۶ روز كاري مرخصي با حقوق دارد' }] },
    { text: 'دو', quotes: [{ passage: 1, quote: 'در هر سال ۳۰ روز کاری مرخصی' }] },
    { text: 'سه', quotes: [{ passage: 99, quote: '26 روز کاری مرخصی با حقوق' }] },
  ] }), 'مرخصی', hits);
  assert.equal(cut(hits[0]!.text, real!.sources[0]!.span), 'در هر سال ۲۶ روز کاری مرخصی با حقوق دارد');
  assert.deepEqual(wrong!.sources, []);
  assert.equal(elsewhere!.sources[0]!.hit, 0);
  await assert.rejects(answer({ name: 'x', complete: async () => 'no json' }, 'q', hits));
  assert.equal(locate('متن', 'متن'), null);
});

test('punctuation next to a word does not count as a change of the word', () => {
  assert.deepEqual(words('با یک پارکینگ.', 'با یک پارکینگ و انباری.'), [['same', 'با یک پارکینگ '], ['added', 'و انباری'], ['same', '.']]);
  assert.deepEqual(words('نرخ ۰.۵ درصد', 'نرخ ۰.۷ درصد'), [['same', 'نرخ '], ['removed', '۰.۵ '], ['added', '۰.۷ '], ['same', 'درصد']]);
});

test('a removed document leaves no trace in the index, and no documents means no hits', () => {
  const part = (doc: string, text: string) => ({ doc, index: 0, label: null, page: 1, text });
  const kept = [part('a', 'مبلغ اجاره ماهانه'), part('b', 'مرخصی سالانه کارمند')];
  const index = new Index(kept);
  index.add('c', [part('c', 'اجاره اجاره مرخصی و چیزهای دیگر')]);
  index.remove('c');
  assert.deepEqual(index.search('اجاره مرخصی'), new Index(kept).search('اجاره مرخصی'));
  assert.deepEqual(index.search('اجاره', { docs: [] }), []);
});
