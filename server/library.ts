/** The documents, read into clauses once, and their search index. */
import { clauses, passages, type Clause } from '../core/clauses.ts';
import { facts, type Fact } from '../core/facts.ts';
import { Index } from '../core/search.ts';
import type { Doc } from './store.ts';

export interface Entry { doc: Doc; clauses: (Clause & { facts: Fact[] })[] }

export class Library {
  readonly index = new Index();
  private entries = new Map<string, Entry>();
  constructor(docs: Doc[]) { docs.forEach((doc) => this.add(doc)); }
  add(doc: Doc): Entry {
    const entry = { doc, clauses: clauses(doc.pages).map((c) => ({ ...c, facts: facts(c.text) })) };
    this.entries.set(doc.id, entry);
    this.index.add(doc.id, passages(doc.id, entry.clauses));
    return entry;
  }
  remove(id: string) {
    this.entries.delete(id);
    this.index.remove(id);
  }
  get(id: string) { return this.entries.get(id); }
  all() { return [...this.entries.values()]; }
}
