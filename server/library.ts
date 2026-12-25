/** The documents, read into clauses once, and their search index. */
import { clauses, passages, type Clause, type Passage } from '../core/clauses.ts';
import { facts, type Fact } from '../core/facts.ts';
import { Index, type Hit } from '../core/search.ts';
import type { Doc } from './store.ts';

export interface Entry { doc: Doc; clauses: (Clause & { facts: Fact[] })[]; passages: Passage[] }

/** A vector of length one, so that a dot product is the likeness of two texts. */
function unit(vector: number[]): Float32Array {
  const length = Math.hypot(...vector) || 1;
  return Float32Array.from(vector, (x) => x / length);
}

export class Library {
  readonly index = new Index();
  private entries = new Map<string, Entry>();
  private vectors = new Map<string, Float32Array[]>();
  constructor(docs: Doc[]) { docs.forEach((doc) => this.add(doc)); }
  add(doc: Doc): Entry {
    const found = clauses(doc.pages).map((c) => ({ ...c, facts: facts(c.text) }));
    const entry = { doc, clauses: found, passages: passages(doc.id, found) };
    this.entries.set(doc.id, entry);
    this.index.add(doc.id, entry.passages);
    return entry;
  }
  remove(id: string) {
    this.entries.delete(id);
    this.index.remove(id);
    this.vectors.delete(id);
  }
  setVectors(id: string, vectors: number[][]) {
    if (this.entries.has(id)) this.vectors.set(id, vectors.map(unit));
  }
  /** The passages closest in meaning to the question, among the given documents. */
  nearest(question: number[], docs: string[], limit = 8): Hit[] {
    const wanted = unit(question);
    const hits: Hit[] = [];
    for (const id of docs) {
      this.vectors.get(id)?.forEach((vector, i) => {
        const passage = this.entries.get(id)!.passages[i];
        if (!passage || vector.length !== wanted.length) return;
        hits.push({ ...passage, score: vector.reduce((sum, x, k) => sum + x * wanted[k]!, 0), spans: [] });
      });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
  get(id: string) { return this.entries.get(id); }
  all() { return [...this.entries.values()]; }
}
