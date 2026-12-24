/**
 * Rebuilds lines of text from the pieces of a PDF page. A PDF stores where each glyph is drawn, not the reading order:
 * Persian comes out as single letters from left to right, and in their joined shapes.
 */
import { isHeading } from './clauses.ts';

export interface Item { str: string; transform: number[]; width: number; height: number }
interface Piece { text: string; x: number; end: number; kind: 'R' | 'L' | 'D' | 'N'; gap: boolean }

const RTL = /[\u0590-\u06ef\u06fa-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const SPACE = 0.15; // the narrowest gap between words, as a part of the letter height
const LETTER = /\p{L}/u;
const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '«': '»', '»': '«', '<': '>', '>': '<' };
const mirror = (text: string) => text.replace(/[()[\]{}«»<>]/g, (c) => MIRROR[c]!);

function kindOf(text: string): Piece['kind'] {
  if (/[\u0660-\u0669\u06f0-\u06f9\d]/.test(text) && !LETTER.test(text)) return 'D';
  if (RTL.test(text) && LETTER.test(text)) return 'R';
  return LETTER.test(text) ? 'L' : 'N';
}

/** Puts pieces that read against the direction of the line back in their own order. */
function order(pieces: Piece[], rtl: boolean): Piece[] {
  const sorted = [...pieces].sort((a, b) => (rtl ? b.end - a.end || b.x - a.x : a.x - b.x || a.end - b.end));
  const against = (p: Piece) => (rtl ? p.kind === 'L' || p.kind === 'D' : p.kind === 'R');
  const result: Piece[] = [];
  for (let i = 0; i < sorted.length;) {
    if (!against(sorted[i]!)) { result.push(sorted[i++]!); continue; }
    let end = i;
    for (let k = i + 1; k < sorted.length; k++) {
      const piece = sorted[k]!;
      const between = sorted.slice(end + 1, k);
      const spaced = between.some((p) => !p.text.trim()) || sorted.slice(end + 1, k + 1).some((p) => p.gap);
      if (against(piece)) {
        // «۱۲ ۳۴» are two numbers of a Persian line, but «React 19» and 1406/01/31 read from left to right
        const words = !rtl || piece.kind === 'L' || sorted[end]!.kind === 'L';
        const joined = between.every((p) => /^[\s.,/:\-–_+@#&'٫٬%]*$/.test(p.text));
        if (!joined || (spaced && !words)) break;
        end = k;
      } else if (piece.kind !== 'N') break;
    }
    result.push(...sorted.slice(i, end + 1).reverse());
    i = end + 1;
  }
  return result;
}

function readLine(items: Item[], pageRtl: boolean): string {
  const count = (pattern: RegExp) => items.reduce((n, i) => n + (i.str.match(pattern)?.length ?? 0), 0);
  const right = count(new RegExp(RTL, 'g'));
  const left = count(/[A-Za-z\u00c0-\u024f]/g);
  const rtl = right || left ? right >= left : pageRtl;
  const em = Math.max(...items.map((i) => i.height || Math.abs(i.transform[3] ?? 0)), 1);
  const pieces: Piece[] = items.map((i) => ({ text: i.str, x: i.transform[4]!, end: i.transform[4]! + i.width, kind: kindOf(i.str), gap: false }));
  const across = [...pieces].sort((a, b) => (rtl ? b.end - a.end : a.x - b.x));
  let edge: number | null = null;
  for (const piece of across) {
    if (edge !== null) piece.gap = (rtl ? edge - piece.end : piece.x - edge) > em * SPACE;
    edge = rtl ? Math.min(edge ?? Infinity, piece.x) : Math.max(edge ?? -Infinity, piece.end);
  }
  let line = '';
  let before: Piece | null = null;
  for (const piece of order(pieces, rtl)) {
    const text = rtl && (piece.kind === 'N' || piece.kind === 'R') ? mirror(piece.text) : piece.text;
    const apart = before && Math.max(piece.x - before.end, before.x - piece.end) > em * SPACE;
    if (apart && !/\s$/.test(line) && !/^\s/.test(text)) line += ' ';
    line += text;
    before = piece;
  }
  return line.replace(/[\ufb50-\ufdff\ufe70-\ufefc]+/g, (run) => run.normalize('NFKC')).replace(/\s+/g, ' ').trim();
}

export function readPage(items: Item[]): string {
  const visible = items.filter((i) => i.str !== '');
  const all = visible.map((i) => i.str).join('');
  const pageRtl = (all.match(new RegExp(RTL, 'g'))?.length ?? 0) > (all.match(/[A-Za-z]/g)?.length ?? 0);
  const rows: { y: number; items: Item[] }[] = [];
  for (const item of visible) {
    const y = item.transform[5]!;
    const row = rows.at(-1);
    const height = item.height || Math.abs(item.transform[3] ?? 0) || 1;
    if (row && Math.abs(row.y - y) < height * 0.5) row.items.push(item);
    else if (item.str.trim()) rows.push({ y, items: [item] });
  }
  const lines = rows.map((row) => {
    const solid = row.items.filter((i) => i.str.trim());
    const width = solid.length ? Math.max(...solid.map((i) => i.transform[4]! + i.width)) - Math.min(...solid.map((i) => i.transform[4]!)) : 0;
    return { text: readLine(row.items, pageRtl), width };
  }).filter((l) => l.text);
  const full = Math.max(0, ...lines.map((l) => l.width)) * 0.85;
  // a line that fills the page goes on in the next one
  return lines.reduce((text, line, i) => {
    if (!i) return line.text;
    return text + (lines[i - 1]!.width >= full && !isHeading(line.text) ? ' ' : '\n') + line.text;
  }, '');
}
