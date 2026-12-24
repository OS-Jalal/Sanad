import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { api, ApiError, DEMO, message, startDemo, type Me, type Summary } from './api.ts';
import { Ask } from './Ask.tsx';
import { Compare } from './Compare.tsx';
import { Facts } from './Facts.tsx';
import { Reader } from './Reader.tsx';
import { fa, size, title, type Place } from './ui.tsx';

const SHEETS = { ask: 'پرسش', facts: 'مهلت‌ها و مبلغ‌ها', compare: 'مقایسه' } as const;
type Sheet = keyof typeof SHEETS;

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [failed, setFailed] = useState('');
  const load = useCallback(async () => {
    setFailed('');
    try {
      if (DEMO) await startDemo();
      setMe(await api.me());
    } catch (error) {
      if (error instanceof ApiError && error.message === 'signed_out') setMe(null);
      else setFailed(message(error));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (failed) return <div className="gate"><p role="alert">{failed}</p><button type="button" className="main" onClick={load}>دوباره</button></div>;
  if (me === undefined) return <div className="gate"><p>در حال باز کردن…</p></div>;
  return me ? <Desk me={me} onLeave={() => setMe(null)} /> : <Login onEnter={load} />;
}

function Login({ onEnter }: { onEnter: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try { await api.login(String(form.get('name')), String(form.get('password'))); onEnter(); } catch (e) { setError(message(e)); setBusy(false); }
  }
  return (
    <form className="gate" onSubmit={submit}>
      <h1>سند</h1>
      <p>از قراردادها و آیین‌نامه‌ها بپرسید و بند و صفحه‌ی جواب را ببینید.</p>
      <label>نام<input name="name" autoComplete="username" required maxLength={60} /></label>
      <label>رمز<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="main" disabled={busy}>ورود</button>
    </form>
  );
}

function Desk({ me, onLeave }: { me: Me; onLeave: () => void }) {
  const [sheet, setSheet] = useState<Sheet>('ask');
  const [docs, setDocs] = useState<Summary[] | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try { setDocs(await api.documents()); setError(''); } catch (e) {
      if (e instanceof ApiError && e.message === 'signed_out') onLeave(); else setError(message(e));
    }
  }, [onLeave]);
  useEffect(() => { void refresh(); }, [refresh]);
  // every sheet stays mounted, so a question is still there after a look at the dates
  return (
    <div className="desk">
      <header>
        <h1>سند</h1>
        <nav aria-label="برگه‌ها">{(Object.keys(SHEETS) as Sheet[]).map((name) => (
          <button key={name} type="button" className={name} aria-current={sheet === name ? 'page' : undefined} onClick={() => setSheet(name)}>{SHEETS[name]}</button>
        ))}</nav>
        <p className="who">{DEMO ? 'نسخه‌ی نمایشی' : me.name}{!DEMO && <button type="button" onClick={async () => { await api.logout().catch(() => {}); onLeave(); }}>خروج</button>}</p>
      </header>
      <main className={`sheet ${sheet}`}>
        {error && <p className="error" role="alert">{error}</p>}
        <div hidden={sheet !== 'ask'}><Ask me={me} docs={docs ?? []} onOpen={setPlace} /></div>
        {docs && <div hidden={sheet !== 'facts'}><Facts docs={docs} onOpen={setPlace} /></div>}
        {docs && <div hidden={sheet !== 'compare'}><Compare docs={docs} /></div>}
      </main>
      <Folder me={me} docs={docs} onChange={refresh} onOpen={(doc) => setPlace({ doc, clause: null, page: 0, quote: '' })} />
      {place && <Reader place={place} onClose={() => setPlace(null)} />}
    </div>
  );
}

function Folder({ me, docs, onChange, onOpen }: { me: Me; docs: Summary[] | null; onChange: () => Promise<void>; onOpen: (id: string) => void }) {
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [over, setOver] = useState(false);
  const busy = useRef(false);
  async function add(list: FileList | null) {
    const files = [...(list ?? [])]; // the list itself empties when the field is cleared
    if (!files.length || busy.current) return;
    busy.current = true;
    const problems: string[] = [];
    let added = 0;
    for (const file of files) {
      setStatus({ text: `در حال خواندن «${file.name}»…` });
      try { await api.upload(file); added++; } catch (e) { problems.push(`${file.name}: ${message(e)}`); }
    }
    await onChange();
    busy.current = false;
    setStatus({ text: [added ? `${fa(added)} سند اضافه شد.` : '', ...problems].filter(Boolean).join('\n'), bad: problems.length > 0 });
  }
  async function remove(doc: Summary) {
    if (!confirm(`«${title(doc.name)}» برای همیشه حذف شود؟`)) return;
    try { await api.remove(doc.id); setStatus({ text: 'سند حذف شد.' }); } catch (e) { setStatus({ text: message(e), bad: true }); }
    await onChange();
  }
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); void add(event.dataTransfer.files); };
  return (
    <aside className={over ? 'folder over' : 'folder'} aria-label="سندها" {...(me.editor && { onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: drop })}>
      <h2>سندها</h2>
      {me.editor && (
        <div className="add">
          <label className="main">افزودن سند<input type="file" multiple accept=".pdf,.docx,.txt,.md" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} /></label>
          <p>PDF، Word یا متن؛ می‌توانید فایل را اینجا رها کنید.{DEMO && ' در دمو، فایل از مرورگر شما بیرون نمی‌رود و با بستن صفحه پاک می‌شود.'}</p>
        </div>
      )}
      <p className={status?.bad ? 'error lines' : 'lines'} role="status">{status?.text}</p>
      {docs?.length === 0 && <p>هنوز سندی نیست.</p>}
      <ul>{docs?.map((doc) => (
        <li key={doc.id}>
          <button type="button" className="open" onClick={() => onOpen(doc.id)}><b>{title(doc.name)}</b><span>{fa(doc.pages)} صفحه، {doc.clauses ? `${fa(doc.clauses)} بند` : 'بدون بند'}، {size(doc.size)}</span></button>
          {me.editor && <button type="button" className="remove" aria-label={`حذف ${title(doc.name)}`} onClick={() => remove(doc)}>×</button>}
        </li>
      ))}</ul>
    </aside>
  );
}
