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
  private entries: Entry[] = [];
  private inDocs = new Map<string, number>();
  private total = 0;

  constructor(all: Passage[]) {
    for (const passage of all) {
      // the clause name counts too, so «ماده ۵» finds clause 5
      const list = terms(mapped(`${passage.label ?? ''} ${passage.text}`));
      const counts = new Map<string, number>();
      for (const { term } of list) counts.set(term, (counts.get(term) ?? 0) + 1);
      for (const term of counts.keys()) this.inDocs.set(term, (this.inDocs.get(term) ?? 0) + 1);
      this.total += list.length;
      this.entries.push({ passage, counts, length: list.length });
    }
  }

  search(question: string, { docs, limit = 8 }: { docs?: string[]; limit?: number } = {}): Hit[] {
    const weights = new Map<string, number>();
    const asked = [...new Set(terms(mapped(question)).map((t) => t.term))];
    for (const term of asked) for (const other of RELATED.get(term) ?? []) weights.set(other, 0.4);
    for (const term of asked) weights.set(term, 1);
    const n = this.entries.length;
    const average = this.total / Math.max(n, 1);
    const hits: Hit[] = [];
    for (const { passage, counts, length } of this.entries) {
      if (docs && !docs.includes(passage.doc)) continue;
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
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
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
