import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, DEMO, message, type Answer, type Me, type Summary } from './api.ts';
import { QUESTIONS } from './questions.ts';
import { Marked, Source, title, type Place } from './ui.tsx';

export function Ask({ me, docs, request, onOpen }: { me: Me; docs: Summary[]; request: { question: string; n: number } | null; onOpen: (place: Place) => void }) {
  const [text, setText] = useState('');
  const [doc, setDoc] = useState('');
  const [state, setState] = useState<{ asked?: string; busy?: boolean; answer?: Answer; error?: string }>({});
  const turn = useRef(0);
  async function ask(question: string, scope = doc) {
    if (question.trim().length < 2) return;
    const mine = ++turn.current;
    setState({ asked: question, busy: true });
    try {
      const answer = await api.ask(question, docs.some((d) => d.id === scope) ? [scope] : []);
      if (mine === turn.current) setState({ asked: question, answer });
    } catch (e) { if (mine === turn.current) setState({ asked: question, error: message(e) }); }
  }
  // a question typed on the home view
  useEffect(() => {
    if (!request) return;
    setText(request.question);
    setDoc('');
    void ask(request.question, ''); // the home view asks all documents
  }, [request]);
  const { answer } = state;
  const open = (hit: Answer['hits'][number], quote: string) => onOpen({ doc: hit.doc, clause: hit.label, page: hit.page, quote });
  return (
    <>
      <form className="question" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(text); }}>
        <h1><label htmlFor="q">از سندها بپرسید</label></h1>
        <div><input id="q" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="مثلاً: برای فسخ، چند روز زودتر باید خبر بدهم؟" enterKeyHint="search" />
          <button className="main" disabled={state.busy}>بپرس</button></div>
        <label className="scope">در <select aria-label="جستجو در" value={doc} onChange={(e) => setDoc(e.target.value)}><option value="">همه‌ی سندها</option>{docs.map((d) => <option key={d.id} value={d.id}>{title(d.name)}</option>)}</select></label>
      </form>
      {DEMO && !state.asked && <ul className="examples" aria-label="پرسش‌های نمونه">{QUESTIONS.map((q) => <li key={q}><button type="button" onClick={() => { setText(q); void ask(q); }}>{q}</button></li>)}</ul>}
      <div aria-live="polite">
        {state.busy && <p>{me.model ? 'در حال خواندن بندها و نوشتن جواب…' : 'در حال گشتن…'}</p>}
        {state.error && <p className="error">{state.error}</p>}
        {answer?.statements && answer.statements.length > 0 && (
          <section className="answer"><h2>جواب</h2>
            <ol>{answer.statements.map((s, i) => (
              <li key={i} className={s.sources.length ? '' : 'unproven'}><p>{s.text}</p>
                {s.sources.length ? s.sources.map(({ hit, span }, k) => { const h = answer.hits[hit]!; return <Source key={k} name={h.name} label={h.label} page={h.page} onOpen={() => open(h, h.text.slice(...span))} />; })
                  : <p className="error">برای این جمله مدرکی در سندها پیدا نشد؛ به آن تکیه نکنید.</p>}</li>
            ))}</ol>
            <p className="note">{DEMO ? 'این جواب از پیش برای دمو نوشته شده، ولی نقل‌قول‌هایش همین حالا با متن سند تطبیق داده شده‌اند.' : 'جواب را مدل زبانی نوشته و نقل‌قول‌هایش با متن سند تطبیق داده شده‌اند. پیش از تصمیم، خود بند را بخوانید.'}</p>
          </section>
        )}
        {answer?.statements?.length === 0 && <p>جواب این پرسش در سندها نبود. نزدیک‌ترین بندها را ببینید.</p>}
        {answer?.error && <p className="note">{DEMO ? 'در دمو جواب نوشتاری فقط برای پرسش‌های نمونه هست. بندهای زیر را جستجوی واقعی پیدا کرده.' : 'مدل زبانی جواب نداد، ولی بندهای مرتبط این‌ها هستند.'}</p>}
        {answer && (answer.hits.length ? (
          <section className="hits"><h2>بندهای مرتبط</h2>
            <ol>{answer.hits.map((h) => <li className="entry" key={`${h.doc}/${h.index}`}><Source name={h.name} label={h.label} page={h.page} onOpen={() => open(h, h.text)} /><p className="body"><Marked text={h.text} spans={h.spans} /></p></li>)}</ol>
          </section>
        ) : <p>بندی با این کلمه‌ها پیدا نشد. با کلمه‌های خود سند امتحان کنید.</p>)}
      </div>
    </>
  );
}
