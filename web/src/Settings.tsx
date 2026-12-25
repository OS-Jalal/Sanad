import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, message, type Activity, type Folder, type FolderBody, type Me, type Person, type Role } from './api.ts';
import { day, fa } from './ui.tsx';

const ROLES: Record<Role, string> = { reader: 'خواننده', editor: 'ویرایشگر', admin: 'مدیر' };
const ACTIONS: Record<string, string> = {
  login: 'وارد شد', upload: 'سند افزود', delete: 'سند حذف کرد', move: 'سند را جابه‌جا کرد', feed: 'لینک تقویم ساخت', edit: 'سند را ویرایش کرد', password: 'رمزش را تغییر داد',
  user_add: 'کاربر ساخت', user_change: 'کاربر را تغییر داد', folder_add: 'پوشه ساخت', folder_change: 'پوشه را تغییر داد', folder_delete: 'پوشه را حذف کرد',
};
type Status = { text: string; bad?: boolean } | null;
const Note = ({ status }: { status: Status }) => <p className={status?.bad ? 'error' : ''} role="status">{status?.text}</p>;

export function Settings({ me, onChange }: { me: Me; onChange: () => Promise<void> }) {
  return (
    <div className="view settings">
      <h1>تنظیمات</h1>
      <Password />
      <Feed />
      {me.role === 'admin' && <Admin me={me} onChange={onChange} />}
    </div>
  );
}

function Password() {
  const [status, setStatus] = useState<Status>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await api.changePassword(String(data.get('current')), String(data.get('password')));
      form.reset();
      setStatus({ text: 'رمز تغییر کرد.' });
    } catch (e) { setStatus({ text: e instanceof ApiError && e.message === 'login' ? 'رمز فعلی درست نیست.' : message(e), bad: true }); }
  }
  return (
    <section className="card" aria-labelledby="password-title">
      <h2 id="password-title">رمز من</h2>
      <form className="fields" onSubmit={submit}>
        <label>رمز فعلی<input name="current" type="password" autoComplete="current-password" required /></label>
        <label>رمز تازه<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
        <button className="main">تغییر رمز</button>
      </form>
      <Note status={status} />
    </section>
  );
}

function Feed() {
  const [active, setActive] = useState(false);
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<Status>(null);
  useEffect(() => { api.feed().then((f) => setActive(f.active), () => {}); }, []);
  const act = (work: () => Promise<unknown>) => work().catch((e) => setStatus({ text: message(e), bad: true }));
  return (
    <section className="card" aria-labelledby="feed-title">
      <h2 id="feed-title">تقویم مهلت‌ها</h2>
      <p className="note">با این لینک، تقویم گوشی یا رایانه‌تان تاریخ‌های سندها را خودش به‌روز نگه می‌دارد. هر کس لینک را داشته باشد این تاریخ‌ها و متن بندشان را می‌بیند؛ آن را به کسی ندهید. تغییر رمز هم لینک را باطل می‌کند.</p>
      {url && <label className="link">لینک تقویم<input readOnly dir="ltr" value={url} onFocus={(e) => e.target.select()} /></label>}
      {url && <p className="note">این لینک فقط همین یک بار نشان داده می‌شود. آن را در برنامه‌ی تقویم، بخش «افزودن تقویم از نشانی»، وارد کنید.</p>}
      {!url && active && <p>یک لینک فعال دارید. ساختن لینک تازه، قبلی را باطل می‌کند.</p>}
      <div className="actions">
        <button type="button" className="main" onClick={() => void act(async () => { setUrl((await api.makeFeed()).url); setActive(true); setStatus(null); })}>ساختن لینک تقویم</button>
        {active && <button type="button" className="danger" onClick={() => void act(async () => { await api.dropFeed(); setActive(false); setUrl(''); setStatus({ text: 'لینک باطل شد.' }); })}>باطل کردن لینک</button>}
      </div>
      <Note status={status} />
    </section>
  );
}

function Admin({ me, onChange }: { me: Me; onChange: () => Promise<void> }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [status, setStatus] = useState<Status>(null);
  const load = useCallback(async () => {
    try {
      const [p, f, a] = await Promise.all([api.people(), api.folders(), api.activity()]);
      setPeople(p);
      setFolders(f);
      setActivity(a);
    } catch (e) { setStatus({ text: message(e), bad: true }); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function act(work: () => Promise<unknown>, done: string): Promise<boolean> {
    let ok = true;
    try { await work(); setStatus({ text: done }); } catch (e) { ok = false; setStatus({ text: message(e), bad: true }); }
    await load();
    await onChange(); // the documents view lists folders too
    return ok;
  }
  async function addPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (await act(() => api.addPerson(String(data.get('name')), String(data.get('password')), data.get('role') as Role), 'کاربر ساخته شد.')) form.reset();
  }
  return (
    <>
      <div className="notice"><Note status={status} /></div>
      <section className="card" aria-labelledby="people-title">
        <h2 id="people-title">کاربران</h2>
        <ul className="people">{people.map((p) => (
          <li key={p.id}>
            <b>{p.name}</b>
            {p.name === me.name ? <span className="note">{ROLES[p.role]}، خودتان</span> : <>
              <select aria-label={`نقش ${p.name}`} value={p.role} onChange={(e) => void act(() => api.savePerson(p.id, { role: e.target.value as Role }), 'ذخیره شد.')}>
                {Object.entries(ROLES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
              <label className="check"><input type="checkbox" checked={p.active} onChange={(e) => void act(() => api.savePerson(p.id, { active: e.target.checked }), 'ذخیره شد.')} />فعال</label>
              <details>
                <summary>رمز تازه برای {p.name}</summary>
                <form className="fields" onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  void act(() => api.savePerson(p.id, { password: String(new FormData(form).get('password')) }), 'رمز عوض شد.').then((ok) => ok && form.reset());
                }}>
                  <label>رمز<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
                  <button className="main">ذخیره‌ی رمز</button>
                </form>
              </details>
            </>}
          </li>
        ))}</ul>
        <form className="fields" onSubmit={addPerson}>
          <label>نام کاربر تازه<input name="name" autoComplete="off" required maxLength={60} /></label>
          <label>رمز کاربر تازه<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
          <label>نقش<select name="role" defaultValue="reader">{Object.entries(ROLES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
          <button className="main">ساختن کاربر</button>
        </form>
      </section>
      <section className="card" aria-labelledby="folders-title">
        <h2 id="folders-title">پوشه‌ها</h2>
        <p className="note">پوشه‌ی «همگانی» را همه می‌بینند. مدیرها همه‌ی پوشه‌ها را می‌بینند.</p>
        {folders.filter((f) => f.id !== 'public').map((f) => (
          <FolderForm key={`${f.id}-${f.name}-${f.everyone}-${f.members}`} folder={f} people={people}
            onSave={(body) => act(() => api.saveFolder(f.id, body), 'ذخیره شد.')}
            onRemove={() => { if (confirm(`پوشه‌ی «${f.name}» حذف شود؟`)) void act(() => api.removeFolder(f.id), 'پوشه حذف شد.'); }} />
        ))}
        <FolderForm key={`new-${folders.length}`} people={people} onSave={(body) => act(() => api.addFolder(body), 'پوشه ساخته شد.')} />
      </section>
      <section className="card" aria-labelledby="activity-title">
        <h2 id="activity-title">فعالیت‌ها</h2>
        <ol className="activity">{activity.slice(0, 50).map((a, i) => (
          <li key={i}><span><b>{a.user}</b> {ACTIONS[a.action] ?? a.action}{a.target && `: ${a.target}`}</span><time>{day(a.at)}، {new Date(a.at).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}</time></li>
        ))}</ol>
        {activity.length > 50 && <p className="note">{fa(50)} مورد آخر نشان داده شده است.</p>}
      </section>
    </>
  );
}

function FolderForm({ folder, people, onSave, onRemove }: { folder?: Folder; people: Person[]; onSave: (body: FolderBody) => Promise<boolean>; onRemove?: () => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const [everyone, setEveryone] = useState(folder?.everyone ?? false);
  const [members, setMembers] = useState<number[]>(folder?.members ?? []);
  return (
    <form className="folder-form" onSubmit={(e) => { e.preventDefault(); void onSave({ name, everyone, members }); }}>
      <div className="fields">
        <label>{folder ? 'نام پوشه' : 'نام پوشه‌ی تازه'}<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></label>
        <label className="check"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />همه ببینند</label>
      </div>
      {!everyone && (
        <fieldset><legend>اعضا</legend>{people.filter((p) => p.role !== 'admin').map((p) => (
          <label key={p.id} className="check"><input type="checkbox" checked={members.includes(p.id)} onChange={(e) => setMembers(e.target.checked ? [...members, p.id] : members.filter((m) => m !== p.id))} />{p.name}</label>
        ))}</fieldset>
      )}
      <div className="actions">
        <button className="main">{folder ? `ذخیره‌ی ${folder.name}` : 'ساختن پوشه'}</button>
        {onRemove && <button type="button" className="danger" onClick={onRemove}>حذف پوشه</button>}
      </div>
    </form>
  );
}
