/** Dates with the number of days from today, the nearest first. */
import type { FoundFact } from './api.ts';
import { fa } from './ui.tsx';

export type Dated = FoundFact & { date: string; left: number };
export function dated(facts: FoundFact[]): Dated[] {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return facts.flatMap((f) => (f.date ? [{ ...f, date: f.date, left: Math.round((Date.parse(f.date) - today) / 86_400_000) }] : [])).sort((a, b) => a.left - b.left);
}
export const distance = (left: number) => (left === 0 ? 'امروز' : left > 0 ? `${fa(left)} روز دیگر` : `${fa(-left)} روز پیش`);
