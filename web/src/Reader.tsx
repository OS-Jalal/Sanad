import { useEffect, useMemo, useRef, useState } from 'react';
import { locate } from '../../core/search.ts';
import { back, mapped, normalize, type Span } from '../../core/text.ts';
import { api, message, type FullDoc } from './api.ts';
import { fa, Marked, title, type Place } from './ui.tsx';

/** Every place the words stand in a text, ignoring spelling variants. */
function every(text: string, wanted: string): Span[] {
  const map = mapped(text);
  const spans: Span[] = [];
  for (let at = map.text.indexOf(wanted); at >= 0; at = map.text.indexOf(wanted, at + wanted.length)) spans.push(back(map, at, at + wanted.length));
  return spans;
}

/** The document itself, opened at the clause, with the quoted words underlined in pen. */
export function Reader({ place, onClose }: { place: Place; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [doc, setDoc] = useState<FullDoc | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [current, setCurrent] = useState(-1);
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    let live = true;
    api.document(place.doc).then((d) => { if (live) setDoc(d); }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [place]);
  const find = (text: string): Span | null => {
    const exact = text.indexOf(place.quote);
    return exact >= 0 ? [exact, exact + place.quote.length] : locate(text, place.quote);
  };
  const at = doc && place.page ? doc.text.findIndex((c) => c.label === place.clause && c.page === place.page && find(c.text)) : -1;
  useEffect(() => {
    if (doc) box.current?.querySelector(at >= 0 ? 'u, .here' : '.page')?.scrollIntoView({ block: at >= 0 ? 'center' : 'start' });
  }, [doc, at]);

  const wanted = normalize(search);
  const found = useMemo(() => (doc && wanted.length > 1 ? doc.text.map((c) => every(c.text, wanted)) : null), [doc, wanted]);
  const count = found?.reduce((n, spans) => n + spans.length, 0) ?? 0;
  useEffect(() => { setCurrent(-1); }, [wanted]);
  function step(by: number) {
    if (!count) return;
    const next = current < 0 ? (by > 0 ? 0 : count - 1) : (current + by + count) % count;
    const marks = box.current!.querySelectorAll('mark');
    marks.forEach((m, i) => m.classList.toggle('now', i === next));
    marks[next]?.scrollIntoView({ block: 'center' });
    setCurrent(next);
  }
  function jump(index: string) {
    const clause = box.current?.querySelector(`[data-clause="${index}"]`);
    box.current?.querySelector('.jumped')?.classList.remove('jumped');
    clause?.classList.add('jumped');
    clause?.scrollIntoView({ block: 'start' });
  }
  let page = 0;
  return (
    <dialog ref={box} className="reader" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current.close(); }} aria-label={doc ? title(doc.name) : 'سند'}>
      <div className="paper">
        <div className="top">
          <div className="bar"><h2>{doc ? title(doc.name) : 'در حال باز کردن…'}</h2>
            {doc && <button type="button" onClick={() => api.download(`/api/documents/${doc.id}/file`, doc.name).catch((e) => setError(message(e)))}>دریافت فایل</button>}
            <button type="button" onClick={() => box.current?.close()}>بستن</button></div>
          {doc && (
            <div className="tools">
              <input type="search" aria-label="جستجو در این سند" placeholder="جستجو در این سند" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); }} />
              {found && <><span role="status">{count ? `${current < 0 ? '' : `${fa(current + 1)} از `}${fa(count)} مورد` : 'پیدا نشد'}</span>
                <button type="button" aria-label="مورد قبلی" disabled={!count} onClick={() => step(-1)}>▲</button>
                <button type="button" aria-label="مورد بعدی" disabled={!count} onClick={() => step(1)}>▼</button></>}
              {doc.text.some((c) => c.label) && (
                <select aria-label="رفتن به بند" value="" onChange={(e) => jump(e.target.value)}>
                  <option value="" disabled>رفتن به بند…</option>
                  {doc.text.map((c, i) => c.label && <option key={i} value={i}>{c.label}</option>)}
                </select>
              )}
            </div>
          )}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {doc?.ocr && <p className="note">این سند از روی تصویر صفحه‌ها خوانده شده است و ممکن است غلط داشته باشد، به‌ویژه در رقم‌ها. با فایل اصلی مقایسه کنید.</p>}
        {doc?.text.map((clause, i) => {
          const fresh = clause.page !== page;
          page = clause.page;
          const span = i === at && !found ? find(clause.text) : null;
          // underlining a whole clause says nothing; the bar beside it is enough
          const whole = span && span[1] - span[0] > clause.text.length * 0.8;
          return (
            <div key={i} data-clause={i}>{fresh && <p className="page">صفحه‌ی {fa(clause.page)}</p>}
              <p className={i === at ? 'body here' : 'body'}>{found ? <Marked text={clause.text} spans={found[i]!} /> : <Marked text={clause.text} spans={span && !whole ? [span] : []} as="u" />}</p>
            </div>
          );
        })}
      </div>
    </dialog>
  );
}
