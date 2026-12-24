/** What changed between two versions of a document, clause by clause. */
import type { Clause } from './clauses.ts';
import { mapped, normalize, terms } from './text.ts';

export type Piece = [kind: 'same' | 'removed' | 'added', text: string];
export type Row =
  | { kind: 'same' | 'changed'; before: Clause; after: Clause; pieces: Piece[] }
  | { kind: 'removed'; before: Clause }
  | { kind: 'added'; after: Clause };

const bag = (clause: Clause) => new Set(terms(mapped(clause.text)).map((t) => t.term));
function likeness(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const term of a) if (b.has(term)) shared++;
  return shared / Math.max(1, a.size + b.size - shared);
}

export function compare(before: Clause[], after: Clause[]): Row[] {
  const partner = new Map<number, number>(); // index after → index before
  const free = new Set(before.keys());
  const pair = (i: number, j: number) => { partner.set(j, i); free.delete(i); };
  const waiting = () => [...after.keys()].filter((j) => !partner.has(j));

  const texts = before.map((c) => normalize(c.text));
  for (const j of waiting()) {
    const text = normalize(after[j]!.text);
    const i = [...free].find((k) => texts[k] === text);
    if (i !== undefined) pair(i, j);
  }
  const bagsBefore = before.map(bag);
  const bagsAfter = after.map(bag);
  const scores = waiting().flatMap((j) => [...free].map((i) => {
    const label = before[i]!.label !== null && before[i]!.label === after[j]!.label;
    return { i, j, score: likeness(bagsBefore[i]!, bagsAfter[j]!) + (label ? 0.25 : 0) };
  })).filter((s) => s.score >= 0.4).sort((a, b) => b.score - a.score);
  for (const { i, j } of scores) if (free.has(i) && !partner.has(j)) pair(i, j);

  const rows: Row[] = [];
  const gone = [...free].sort((a, b) => a - b);
  const leave = (limit: number) => { while (gone.length && gone[0]! < limit) rows.push({ kind: 'removed', before: before[gone.shift()!]! }); };
  after.forEach((clause, j) => {
    const i = partner.get(j);
    if (i === undefined) { rows.push({ kind: 'added', after: clause }); return; }
    leave(i);
    const same = texts[i] === normalize(clause.text);
    rows.push({ kind: same ? 'same' : 'changed', before: before[i]!, after: clause, pieces: same ? [['same', clause.text]] : words(before[i]!.text, clause.text) });
  });
  leave(Infinity);
  return rows;
}

// a number with its separators, a word, or one punctuation mark; each with the space after it
const PART = /(?:\p{N}+(?:[.,/٫٬]\p{N}+)+|[\p{L}\p{M}\p{N}\u200c]+|\S)\s*/gu;

/** A word by word difference. Spelling variants of the same word count as equal. */
export function words(a: string, b: string): Piece[] {
  const left = a.match(PART) ?? [];
  const right = b.match(PART) ?? [];
  if (left.length * right.length > 4_000_000) return [['removed', a], ['added', b]];
  const key = (part: string) => normalize(part) || part.trim();
  const x = left.map(key);
  const y = right.map(key);
  const width = right.length + 1;
  const table = new Uint32Array((left.length + 1) * width); // longest common run from each pair of positions
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  const pieces: Piece[] = [];
  const push = (kind: Piece[0], text: string) => {
    const last = pieces.at(-1);
    if (last?.[0] === kind) last[1] += text;
    else pieces.push([kind, text]);
  };
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && x[i] === y[j]) { push('same', right[j]!); i++; j++; }
    else if (i < left.length && (j === right.length || table[(i + 1) * width + j]! >= table[i * width + j + 1]!)) push('removed', left[i++]!);
    else push('added', right[j++]!);
  }
  return pieces;
}
