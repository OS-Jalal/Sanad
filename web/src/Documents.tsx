import { useRef, useState, type DragEvent } from 'react';
import { api, DEMO, message, type Me, type Summary } from './api.ts';
import { fa, size, title } from './ui.tsx';

export function Documents({ me, docs, onChange, onOpen }: { me: Me; docs: Summary[] | null; onChange: () => Promise<void>; onOpen: (id: string) => void }) {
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
    <section aria-label="سندها" className={over ? 'documents over' : 'documents'} {...(me.editor && { onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: drop })}>
      <div className="head">
        <h1>سندها</h1>
        {me.editor && <label className="main">افزودن سند<input type="file" multiple accept=".pdf,.docx,.txt,.md" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} /></label>}
      </div>
      {me.editor && <p className="note">PDF، Word یا متن؛ می‌توانید فایل را اینجا رها کنید.{DEMO && ' در دمو، فایل از مرورگر شما بیرون نمی‌رود و با بستن صفحه پاک می‌شود.'}</p>}
      <p className={status?.bad ? 'error lines' : 'lines'} role="status">{status?.text}</p>
      {docs?.length === 0 && <p className="empty">هنوز سندی نیست.</p>}
      <ul className="files">{docs?.map((doc) => (
        <li key={doc.id}>
          <button type="button" className="open" onClick={() => onOpen(doc.id)}><b>{title(doc.name)}</b><span>{fa(doc.pages)} صفحه، {doc.clauses ? `${fa(doc.clauses)} بند` : 'بدون بند'}، {size(doc.size)}</span></button>
          {me.editor && <button type="button" className="remove" aria-label={`حذف ${title(doc.name)}`} onClick={() => remove(doc)}>×</button>}
        </li>
      ))}</ul>
    </section>
  );
}
