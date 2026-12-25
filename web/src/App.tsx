import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, DEMO, message, startDemo, type Folder, type Me, type Summary } from './api.ts';
import { Ask } from './Ask.tsx';
import { Compare } from './Compare.tsx';
import { Documents } from './Documents.tsx';
import { Facts } from './Facts.tsx';
import { Home } from './Home.tsx';
import { Reader } from './Reader.tsx';
import { Settings } from './Settings.tsx';
import { go, Shell, useView, type View } from './shell.tsx';
import type { Place } from './ui.tsx';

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
  const asked = useView();
  const view: View = DEMO && asked === 'settings' ? '' : asked; // the demo has no accounts to set
  const [docs, setDocs] = useState<Summary[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [request, setRequest] = useState<{ question: string; n: number } | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const [list, places] = await Promise.all([api.documents(), api.folders()]);
      setDocs(list);
      setFolders(places);
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.message === 'signed_out') onLeave(); else setError(message(e));
    }
  }, [onLeave]);
  useEffect(() => { void refresh(); }, [refresh]);
  const askFor = (question: string) => { setRequest({ question, n: (request?.n ?? 0) + 1 }); go('ask'); };
  const leave = async () => { await api.logout().catch(() => {}); location.hash = ''; onLeave(); };
  // every view stays mounted, so a question is still there after a look at the dates
  const panel = (name: View, content: ReactNode) => <div className={`view ${name || 'home'}`} hidden={view !== name}>{content}</div>;
  return (
    <Shell view={view} who={DEMO ? 'نسخه‌ی نمایشی' : me.name} settings={!DEMO} {...(!DEMO && { onLeave: () => void leave() })}>
      {error && <p className="error" role="alert">{error}</p>}
      {docs && panel('', <Home docs={docs} demo={DEMO} onAsk={askFor} onOpen={setPlace} />)}
      {panel('ask', <Ask me={me} docs={docs ?? []} request={request} onOpen={setPlace} />)}
      {panel('documents', <Documents me={me} docs={docs} folders={folders} onChange={refresh} onOpen={(doc) => setPlace({ doc, clause: null, page: 0, quote: '' })} />)}
      {docs && panel('facts', <Facts docs={docs} onOpen={setPlace} />)}
      {docs && panel('compare', <Compare docs={docs} />)}
      {!DEMO && view === 'settings' && <Settings me={me} onChange={refresh} />}
      {place && <Reader place={place} onClose={() => setPlace(null)} />}
    </Shell>
  );
}
