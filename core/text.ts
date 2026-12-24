/** One spelling for Persian and mixed text, with the way back to the text as written. */

const LETTERS: Record<string, string> = {
  ي: 'ی', ى: 'ی', ك: 'ک', ة: 'ه', ٱ: 'ا', '٬': ',', '٫': '.', '٪': '%', '\u200c': ' ', '\u200b': ' ', ـ: '',
};
for (let i = 0; i < 10; i++) {
  LETTERS[String.fromCharCode(0x6f0 + i)] = String(i);
  LETTERS[String.fromCharCode(0x660 + i)] = String(i);
}
const swap = (text: string) => Array.from(text, (c) => LETTERS[c] ?? c).join('');
const plain = (text: string) => swap(swap(text).normalize('NFKD')).toLowerCase().replace(/[\p{Mn}\p{Cf}]/gu, '');

export interface Mapped { text: string; at: [number, number][] }
export type Span = [start: number, end: number];

/** The normalized text, and for each of its characters the place it came from. */
export function mapped(source: string): Mapped {
  let text = '';
  const at: Span[] = [];
  let index = 0;
  for (const char of source) {
    let part = plain(char);
    if (/^\s+$/u.test(part)) part = text === '' || text.endsWith(' ') ? '' : ' ';
    for (let k = 0; k < part.length; k++) at.push([index, index + char.length]);
    text += part;
    index += char.length;
  }
  return { text, at };
}
export const normalize = (source: string) => mapped(source).text.trim();
export const back = (map: Mapped, start: number, end: number): Span => [map.at[start]![0], map.at[end - 1]![1]];

const STOP = new Set((
  'و در به از که این ان را با برای تا یا هر هم ها های ی ای می نمی است هست باشد باشند شود شد شده کرد کند کنند کنیم نیست بود خواهد '
  + 'چه چیست چقدر چند ایا کی کجا چرا چطور چگونه کدام من ما شما او ام ات اش اند بر نیز اگر ولی اما پس دارد دارند داریم '
  + 'the a an of to in is are be for and or on by with what when who how which that this it do does i we my our'
).split(' '));

/** The shared root of forms such as قرارداد، قراردادها، قراردادهای. */
function stem(word: string): string {
  const cut = word.replace(/(هایی|های|ها)$/, '');
  if (cut !== word && cut.length >= 3) return cut;
  if (/^[a-z]{5,}$/.test(word)) return word.replace(/(ies)$/, 'y').replace(/([^s])s$/, '$1');
  return word;
}

export interface Term { term: string; start: number; end: number }
export function terms(map: Mapped): Term[] {
  return Array.from(map.text.matchAll(/\d+(?:[./]\d+)*|[\p{L}]+/gu), (m) => ({ term: stem(m[0]), start: m.index, end: m.index + m[0].length }))
    .filter((t) => !STOP.has(t.term));
}
