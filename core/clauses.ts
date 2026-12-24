/** Splits a document into its clauses, and long clauses into passages short enough to quote. */
import { normalize } from './text.ts';

export interface Clause { label: string | null; page: number; text: string }
export interface Passage extends Clause { doc: string; index: number }

const ORDINAL = 'اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم|یازدهم|دوازدهم|سیزدهم|چهاردهم|پانزدهم|شانزدهم|هفدهم|هجدهم|نوزدهم|بیستم';
const NAMED = new RegExp(`^(ماده|بند|فصل|بخش|تبصره|پیوست|article|section|clause|schedule)(?: واحده)? ?[-–:]? ?(\\d+(?:[-./]\\d+)*|${ORDINAL})?(?=$|[ :.)،–-])`);
const NUMBERED = /^(\d{1,3}(?:[-.]\d{1,3}){0,3})(?:[.)]|[ ]?[-–](?= ))[ ]?(?=\D)/;
const PARENTS = new Set(['ماده', 'بند', 'article', 'section', 'clause']);
const fa = (text: string) => text.replace(/\d/g, (d) => String.fromCharCode(0x6f0 + Number(d)));

function heading(line: string): { word: string; label: string } | null {
  const text = normalize(line);
  const named = NAMED.exec(text);
  // «ماده» in the middle of a sentence that starts a line is not a heading unless a number follows
  if (named && (named[2] || (named[1] === 'تبصره' && /^تبصره ?[:–-]/.test(text)))) {
    const word = named[1]!;
    const latin = /^[a-z]/.test(word);
    const name = latin ? word[0]!.toUpperCase() + word.slice(1) : word;
    return { word, label: [name, named[2] && (latin ? named[2] : fa(named[2]))].filter(Boolean).join(' ') };
  }
  const numbered = NUMBERED.exec(text);
  return numbered ? { word: 'number', label: `بند ${fa(numbered[1]!)}` } : null;
}

export const isHeading = (line: string) => heading(line) !== null;

export function clauses(pages: string[]): Clause[] {
  const found: Clause[] = [];
  let parent: string | null = null;
  let current: Clause | null = null;
  pages.forEach((page, i) => {
    for (const raw of page.split('\n')) {
      const line = raw.replace(/\s+/g, ' ').trim();
      if (!line) continue;
      const head = heading(line);
      if (head) {
        if (PARENTS.has(head.word)) parent = head.label;
        else if (head.word !== 'تبصره' && head.word !== 'number') parent = null;
        const nested = parent && (head.word === 'تبصره' || head.word === 'number');
        current = { label: nested ? `${parent}، ${head.label}` : head.label, page: i + 1, text: line };
        found.push(current);
      } else if (current) current.text += `\n${line}`;
      else {
        current = { label: null, page: i + 1, text: line };
        found.push(current);
      }
    }
    if (current && !current.label) current = null; // text without clauses is cited by its page
  });
  return found;
}

const LIMIT = 700;
export function passages(doc: string, list: Clause[]): Passage[] {
  const parts: Passage[] = [];
  for (const clause of list) {
    let rest = clause.text;
    while (rest) {
      let cut = rest.length;
      if (cut > LIMIT * 1.3) {
        const end = Math.max(...['\n', '. ', '؛ ', '؟ '].map((mark) => rest.lastIndexOf(mark, LIMIT)));
        cut = end > LIMIT / 3 ? end + 1 : Math.max(rest.lastIndexOf(' ', LIMIT), LIMIT / 2);
      }
      const text = rest.slice(0, cut).trim();
      if (text) parts.push({ ...clause, text, doc, index: parts.length });
      rest = rest.slice(cut).trim();
    }
  }
  return parts;
}
