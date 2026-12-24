import { useEffect, useRef, useState } from 'react';
import { locate } from '../../core/search.ts';
import type { Span } from '../../core/text.ts';
import { api, message, type FullDoc } from './api.ts';
import { fa, Marked, title, type Place } from './ui.tsx';

/** The document itself, opened at the clause, with the quoted words underlined in pen. */
export function Reader({ place, onClose }: { place: Place; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [doc, setDoc] = useState<FullDoc | null>(null);
  const [error, setError] = useState('');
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
  let page = 0;
  return (
    <dialog ref={box} className="reader" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current.close(); }} aria-label={doc ? title(doc.name) : 'سند'}>
      <div className="paper">
        <div className="top"><h2>{doc ? title(doc.name) : 'در حال باز کردن…'}</h2>
          {doc && <button type="button" onClick={() => api.download(`/api/documents/${doc.id}/file`, doc.name).catch((e) => setError(message(e)))}>دریافت فایل</button>}
          <button type="button" onClick={() => box.current?.close()}>بستن</button></div>
        {error && <p className="error" role="alert">{error}</p>}
        {doc?.text.map((clause, i) => {
          const fresh = clause.page !== page;
          page = clause.page;
          const span = i === at ? find(clause.text) : null;
          // underlining a whole clause says nothing; the bar beside it is enough
          const whole = span && span[1] - span[0] > clause.text.length * 0.8;
          return <div key={i}>{fresh && <p className="page">صفحه‌ی {fa(clause.page)}</p>}<p className={i === at ? 'body here' : 'body'}><Marked text={clause.text} spans={span && !whole ? [span] : []} as="u" /></p></div>;
        })}
      </div>
    </dialog>
  );
}
