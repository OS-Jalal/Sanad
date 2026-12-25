/** Ranked search over passages (BM25), with a light list of terms that mean the same in contracts. */
import type { Passage } from './clauses.ts';
import { back, mapped, terms, type Span } from './text.ts';

const SAME = [
  'فسخ خاتمه لغو', 'جریمه خسارت التزام', 'حقوق دستمزد مزد', 'مهلت موعد ظرف سررسید', 'مبلغ قیمت بها هزینه', 'محرمانه محرمانگی افشا',
  'مرخصی تعطیلات', 'ضمانت تضمین گارانتی', 'ودیعه رهن سپرده', 'مستاجر اجاره', 'کارفرما شرکت', 'اختلاف داوری دادگاه', 'دورکاری دورکار',
  'termination cancel', 'penalty damages', 'fee price payment', 'confidential disclosure',
].map((line) => line.split(' '));
const RELATED = new Map<string, string[]>();
for (const group of SAME) for (const word of group) RELATED.set(word, [...(RELATED.get(word) ?? []), ...group.filter((w) => w !== word)]);

export interface Hit extends Passage { score: number; spans: Span[] }
interface Entry { passage: Passage; counts: Map<string, number>; length: number }

export class Index {
  private docs = new Map<string, Entry[]>();
  private inDocs = new Map<string, number>();
  private total = 0;
  private size = 0;

  constructor(all: Passage[] = []) {
    // grouped by hand: the demo also runs on phones that lack Map.groupBy
    const grouped = new Map<string, Passage[]>();
    for (const p of all) grouped.set(p.doc, [...(grouped.get(p.doc) ?? []), p]);
    for (const [doc, passages] of grouped) this.add(doc, passages);
  }

  add(doc: string, passages: Passage[]) {
    this.remove(doc);
    this.docs.set(doc, passages.map((passage) => {
      // the clause name counts too, so «ماده ۵» finds clause 5
      const list = terms(mapped(`${passage.label ?? ''} ${passage.text}`));
      const counts = new Map<string, number>();
      for (const { term } of list) counts.set(term, (counts.get(term) ?? 0) + 1);
      for (const term of counts.keys()) this.inDocs.set(term, (this.inDocs.get(term) ?? 0) + 1);
      this.total += list.length;
      this.size++;
      return { passage, counts, length: list.length };
    }));
  }

  remove(doc: string) {
    for (const { counts, length } of this.docs.get(doc) ?? []) {
      for (const term of counts.keys()) {
        const left = this.inDocs.get(term)! - 1;
        if (left) this.inDocs.set(term, left);
        else this.inDocs.delete(term);
      }
      this.total -= length;
      this.size--;
    }
    this.docs.delete(doc);
  }

  search(question: string, { docs, limit = 8 }: { docs?: Iterable<string>; limit?: number } = {}): Hit[] {
    const weights = new Map<string, number>();
    const asked = [...new Set(terms(mapped(question)).map((t) => t.term))];
    for (const term of asked) for (const other of RELATED.get(term) ?? []) weights.set(other, 0.4);
    for (const term of asked) weights.set(term, 1);
    const n = this.size;
    const average = this.total / Math.max(n, 1);
    const hits: Hit[] = [];
    const places = docs ? [...new Set(docs)].map((doc) => this.docs.get(doc) ?? []) : [...this.docs.values()];
    for (const { passage, counts, length } of places.flat()) {
      let score = 0;
      let matched = 0;
      for (const [term, weight] of weights) {
        const count = counts.get(term);
        if (!count) continue;
        const rarity = Math.log(1 + (n - this.inDocs.get(term)! + 0.5) / (this.inDocs.get(term)! + 0.5));
        score += weight * rarity * ((count * 2.2) / (count + 1.2 * (0.25 + (0.75 * length) / average)));
        if (weight === 1) matched++;
      }
      if (!score) continue;
      score *= 0.5 + matched / asked.length; // a passage about the whole question beats one that repeats a word
      hits.push({ ...passage, score, spans: spans(passage.text, new Set(weights.keys())) });
    }
    // ties go by document and place, so the order does not depend on when a document was added
    return hits.sort((a, b) => b.score - a.score || a.doc.localeCompare(b.doc) || a.index - b.index).slice(0, limit);
  }
}

/** Merges two rankings by rank alone, since their scores cannot be compared (reciprocal rank fusion). */
export function fuse(words: Hit[], meaning: Hit[], limit = 8): Hit[] {
  const merged = new Map<string, Hit>();
  for (const list of [words, meaning]) list.forEach((hit, rank) => {
    const key = `${hit.doc}/${hit.index}`;
    const found = merged.get(key) ?? { ...hit, score: 0 }; // the word search comes first and keeps its marks
    found.score += 1 / (60 + rank + 1);
    merged.set(key, found);
  });
  return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

function spans(text: string, wanted: Set<string>): Span[] {
  const map = mapped(text);
  return terms(map).filter((t) => wanted.has(t.term)).map((t) => back(map, t.start, t.end));
}

/** Where a quote stands in a text, ignoring spelling variants, spaces and line breaks. Null when it is not there. */
export function locate(text: string, quote: string): Span | null {
  const map = mapped(text);
  const places = Array.from({ length: map.text.length }, (_, i) => i).filter((i) => map.text[i] !== ' ');
  const wanted = mapped(quote).text.replace(/ /g, '').replace(/^["«“]|["»”.]$/g, '');
  if (wanted.length < 8) return null;
  const start = places.map((i) => map.text[i]).join('').indexOf(wanted);
  return start < 0 ? null : back(map, places[start]!, places[start + wanted.length - 1]! + 1);
}
