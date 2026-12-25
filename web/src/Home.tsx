import { useEffect, useState, type FormEvent } from 'react';
import { api, type FoundFact, type Summary } from './api.ts';
import { dated, distance } from './deadlines.ts';
import { QUESTIONS } from './questions.ts';
import { fa, title, type Place } from './ui.tsx';

const part = (date: string, options: Intl.DateTimeFormatOptions) => new Date(date).toLocaleDateString('fa-IR', { timeZone: 'UTC', ...options });

export function Home({ docs, demo, onAsk, onOpen }: { docs: Summary[]; demo: boolean; onAsk: (question: string) => void; onOpen: (place: Place) => void }) {
  const [facts, setFacts] = useState<FoundFact[] | null>(null);
  useEffect(() => {
    let live = true;
    api.facts().then((f) => { if (live) setFacts(f); }, () => { if (live) setFacts([]); });
    return () => { live = false; };
  }, [docs]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = String(new FormData(event.currentTarget).get('q')).trim();
    if (question.length < 2) return;
    event.currentTarget.reset();
    onAsk(question);
  }
  const upcoming = dated(facts ?? []).filter((f) => f.left >= 0).slice(0, 5);
  const recent = [...docs].sort((a, b) => b.added - a.added).slice(0, 4);
  return (
    <>
      <div className="hero">
        <h1>در سندهایتان دنبال چه هستید؟</h1>
        <form onSubmit={submit}>
          <input name="q" aria-label="پرسش سریع" placeholder="مثلاً: مهلت فسخ چقدر است؟" maxLength={500} enterKeyHint="search" />
          <button className="main">بپرس</button>
        </form>
        {demo && <ul className="examples">{QUESTIONS.map((q) => <li key={q}><button type="button" onClick={() => onAsk(q)}>{q}</button></li>)}</ul>}
      </div>
      <div className="columns">
        <section className="upcoming">
          <h2>مهلت‌های نزدیک</h2>
          {facts && !upcoming.length && <p className="empty">تاریخی در پیش نیست. تاریخ‌های نوشته‌شده در سندها اینجا می‌آیند.</p>}
          <ol>{upcoming.map((f) => (
            <li key={`${f.doc}-${f.clause}-${f.span[0]}`} className={f.left <= 30 ? 'soon' : ''}>
              <button type="button" onClick={() => onOpen({ doc: f.doc, clause: f.label, page: f.page, quote: f.text.slice(...f.span) })}>
                <span className="tile"><b>{part(f.date, { day: 'numeric' })}</b><span>{part(f.date, { month: 'long' })}</span></span>
                <span className="what"><b>{title(f.name)}</b><span>{f.label ?? `صفحه‌ی ${fa(f.page)}`}، {distance(f.left)}</span></span>
              </button>
            </li>
          ))}</ol>
        </section>
        <section className="recent" aria-label="سندهای تازه">
          <h2>سندهای تازه</h2>
          {!recent.length && <p className="empty">هنوز سندی نیست. از بخش <a href="#/documents">سندها</a> اضافه کنید.</p>}
          <ul className="files">{recent.map((doc) => (
            <li key={doc.id}><button type="button" className="open" onClick={() => onOpen({ doc: doc.id, clause: null, page: 0, quote: '' })}><b>{title(doc.name)}</b><span>{fa(doc.pages)} صفحه، {doc.clauses ? `${fa(doc.clauses)} بند` : 'بدون بند'}</span></button></li>
          ))}</ul>
        </section>
      </div>
    </>
  );
}
