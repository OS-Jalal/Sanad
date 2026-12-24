import { useEffect, useState } from 'react';
import { api, message, type FoundFact, type Summary } from './api.ts';
import { day, fa, Marked, Source, type Place } from './ui.tsx';

const KINDS = { duration: 'مهلت‌ها', amount: 'مبلغ‌ها', percent: 'درصدها' } as const;
const DAY = 86_400_000;

export function Facts({ docs, onOpen }: { docs: Summary[]; onOpen: (place: Place) => void }) {
  const [facts, setFacts] = useState<FoundFact[]>([]);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<keyof typeof KINDS>('duration');
  useEffect(() => {
    let live = true;
    api.facts().then((f) => { if (live) { setFacts(f); setError(''); } }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [docs]);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dates = facts.filter((f) => f.date).map((f) => ({ ...f, left: Math.round((Date.parse(f.date!) - today) / DAY) })).sort((a, b) => a.left - b.left);
  const row = (f: FoundFact, i: number) => (
    <li key={i}><Source name={f.name} label={f.label} page={f.page} onOpen={() => onOpen({ doc: f.doc, clause: f.label, page: f.page, quote: f.text.slice(...f.span) })} />
      <p className="body"><Marked text={f.text} spans={[f.span]} /></p></li>
  );
  const group = (list: typeof dates, name: string) => list.length > 0 && (
    <section><h2>{name}</h2><ol className="dates">{list.map((f, i) => (
      <li key={i}><p className="when"><b>{day(f.date!)}</b><span>{f.left === 0 ? 'امروز' : f.left > 0 ? `${fa(f.left)} روز دیگر` : `${fa(-f.left)} روز پیش`}</span></p><ul>{row(f, 0)}</ul></li>
    ))}</ol></section>
  );
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!facts.length) return <p>در سندها تاریخ، مهلت یا مبلغی پیدا نشد.</p>;
  const shown = facts.filter((f) => f.type === kind);
  return (
    <>
      <p className="note">از متن سندها و خودکار بیرون کشیده شده‌اند. ممکن است چیزی جا مانده باشد؛ خود بند را هم ببینید.</p>
      {dates.length > 0 && <button type="button" className="main" onClick={() => api.download('/api/calendar.ics', 'sanad.ics').catch((e) => setError(message(e)))}>افزودن تاریخ‌ها به تقویم</button>}
      {group(dates.filter((f) => f.left >= 0), 'تاریخ‌های پیش رو')}
      {group(dates.filter((f) => f.left < 0).reverse(), 'تاریخ‌های گذشته')}
      <section><div className="choice" role="group" aria-label="نوع">{(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => (
        <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{KINDS[k]} ({fa(facts.filter((f) => f.type === k).length)})</button>
      ))}</div><ol className="plain">{shown.map(row)}</ol></section>
    </>
  );
}
