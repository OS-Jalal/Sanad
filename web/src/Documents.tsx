import { useRef, useState, type DragEvent } from 'react';
import { normalize } from '../../core/text.ts';
import { api, DEMO, message, type Folder, type Me, type Summary } from './api.ts';
import { day, fa, size, title } from './ui.tsx';

export function Documents({ me, docs, folders, onChange, onOpen }: { me: Me; docs: Summary[] | null; folders: Folder[]; onChange: () => Promise<void>; onOpen: (id: string) => void }) {
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  const [over, setOver] = useState(false);
  const [search, setSearch] = useState('');
  const [picked, setFolder] = useState('');
  const [tag, setTag] = useState('');
  const [editing, setEditing] = useState('');
  const busy = useRef(false);
  const folder = folders.some((f) => f.id === picked) ? picked : '';
  const into = folder || 'public';
  async function add(list: FileList | null) {
    const files = [...(list ?? [])]; // the list itself empties when the field is cleared
    if (!files.length || busy.current) return;
    busy.current = true;
    const problems: string[] = [];
    let added = 0;
    for (const [done, file] of files.entries()) {
      setProgress({ done, all: files.length });
      setStatus({ text: `در حال خواندن «${file.name}»…` });
      try { await api.upload(file, into); added++; } catch (e) { problems.push(`${file.name}: ${message(e)}`); }
    }
    await onChange();
    busy.current = false;
    setProgress(null);
    setStatus({ text: [added ? `${fa(added)} سند اضافه شد.` : '', ...problems].filter(Boolean).join('\n'), bad: problems.length > 0 });
  }
  async function act(work: () => Promise<unknown>, done: string) {
    try { await work(); setStatus({ text: done }); } catch (e) { setStatus({ text: message(e), bad: true }); }
    await onChange();
  }
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); void add(event.dataTransfer.files); };
  const wanted = normalize(search);
  const tags = [...new Set(docs?.flatMap((d) => d.tags))].sort((a, b) => a.localeCompare(b, 'fa'));
  const chosen = tags.includes(tag) ? tag : '';
  const shown = docs?.filter((d) => (!folder || d.folder === folder) && (!chosen || d.tags.includes(chosen)) && [d.name, ...d.tags].some((t) => normalize(t).includes(wanted))).sort((a, b) => a.added - b.added);
  const chip = (id: string, name: string) => <button key={id} type="button" aria-pressed={folder === id} onClick={() => setFolder(id)}>{name}</button>;
  return (
    <section aria-label="سندها" className={over ? 'documents over' : 'documents'} {...(me.editor && { onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: drop })}>
      <div className="head">
        <h1>سندها</h1>
        {me.editor && <label className="main">افزودن سند<input type="file" multiple accept=".pdf,.docx,.txt,.md" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} /></label>}
      </div>
      {me.editor && <p className="note">PDF، Word یا متن؛ می‌توانید فایل را اینجا رها کنید.{folders.length > 1 && ` در پوشه‌ی «${folders.find((f) => f.id === into)?.name}» افزوده می‌شود.`}{DEMO && ' در دمو، فایل از مرورگر شما بیرون نمی‌رود و با بستن صفحه پاک می‌شود.'}</p>}
      {progress && <progress aria-label="پیشرفت افزودن" max={progress.all} {...(progress.all > 1 && { value: progress.done })} />}
      <p className={status?.bad ? 'error lines' : 'lines'} role="status">{status?.text}</p>
      <div className="filters">
        <input type="search" aria-label="جستجوی نام سند" placeholder="جستجوی نام سند" value={search} onChange={(e) => setSearch(e.target.value)} />
        {folders.length > 1 && <div className="choice" role="group" aria-label="پوشه">{chip('', 'همه')}{folders.map((f) => chip(f.id, f.name))}</div>}
        {tags.length > 0 && <div className="choice tags" role="group" aria-label="برچسب">{tags.map((t) => <button key={t} type="button" aria-pressed={chosen === t} onClick={() => setTag(chosen === t ? '' : t)}>{t}</button>)}</div>}
      </div>
      {docs?.length === 0 && <p className="empty">هنوز سندی نیست.</p>}
      {docs && docs.length > 0 && shown?.length === 0 && <p className="empty">سندی با این نام در اینجا نیست.</p>}
      <ul className="files">{shown?.map((doc) => (
        <li key={doc.id}>
          <button type="button" className="open" onClick={() => onOpen(doc.id)}><b>{title(doc.name)}</b><span>{fa(doc.pages)} صفحه، {doc.clauses ? `${fa(doc.clauses)} بند` : 'بدون بند'}، {size(doc.size)}، {day(doc.added)}</span>
            {(doc.tags.length > 0 || doc.ocr) && <span className="labels">{doc.ocr && <em>خوانده‌شده با OCR</em>}{doc.tags.map((t) => <i key={t}>{t}</i>)}</span>}</button>
          {me.editor && folders.length > 1 && (
            <select aria-label={`پوشه‌ی ${title(doc.name)}`} value={doc.folder} onChange={(e) => void act(() => api.move(doc.id, e.target.value), 'جابه‌جا شد.')}>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
          )}
          {me.editor && <button type="button" className="edit" aria-label={`ویرایش ${title(doc.name)}`} aria-expanded={editing === doc.id} onClick={() => setEditing(editing === doc.id ? '' : doc.id)}>✎</button>}
          {me.editor && <button type="button" className="remove" aria-label={`حذف ${title(doc.name)}`} onClick={() => { if (confirm(`«${title(doc.name)}» برای همیشه حذف شود؟`)) void act(() => api.remove(doc.id), 'سند حذف شد.'); }}>×</button>}
          {editing === doc.id && (
            <form className="fields edit-form" onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const words = String(data.get('tags')).split(/[،,]/).map((t) => t.trim()).filter(Boolean);
              setEditing('');
              void act(() => api.edit(doc.id, { name: String(data.get('name')), tags: words }), 'ذخیره شد.');
            }}>
              <label>نام سند<input name="name" defaultValue={title(doc.name)} required maxLength={140} /></label>
              <label>برچسب‌ها<input name="tags" defaultValue={doc.tags.join('، ')} placeholder="با ویرگول جدا کنید" /></label>
              <button className="main">ذخیره</button>
            </form>
          )}
        </li>
      ))}</ul>
    </section>
  );
}
