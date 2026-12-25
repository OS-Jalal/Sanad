import { useEffect, useMemo, useState } from 'react';
import type { Row } from '../../core/compare.ts';
import { api, message, type Summary } from './api.ts';
import { fa, title } from './ui.tsx';

const KIND = { changed: 'تغییر کرده', added: 'اضافه شده', removed: 'حذف شده', same: 'بدون تغییر' };

/** The two documents whose names are most alike are probably two versions of one. */
function guess(docs: Summary[]): [string, string] {
  const words = docs.map((d) => new Set(title(d.name).split(/[\s\u200c،_-]+/)));
  let best = 0;
  let pair: [string, string] = ['', ''];
  docs.forEach((a, i) => docs.slice(i + 1).forEach((b, k) => {
    const other = words[i + 1 + k]!;
    const score = [...words[i]!].filter((w) => other.has(w)).length / Math.max(words[i]!.size, other.size);
    if (score > best) { best = score; pair = [a.id, b.id]; }
  }));
  return best >= 0.4 ? pair : ['', ''];
}

export function Compare({ docs }: { docs: Summary[] }) {
  const [picked, setPair] = useState<[string, string] | null>(null);
  const [before, after] = useMemo(() => picked ?? guess(docs), [picked, docs]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const ready = docs.some((d) => d.id === before) && docs.some((d) => d.id === after) && before !== after;
  useEffect(() => {
    let live = true;
    setRows(null);
    setError('');
    if (ready) api.compare(before, after).then((r) => { if (live) setRows(r); }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [before, after, ready]);
  const pick = (value: string, change: (v: string) => void, label: string) => (
    <label>{label}<select value={value} onChange={(e) => change(e.target.value)}><option value="">انتخاب سند</option>{docs.map((d) => <option key={d.id} value={d.id}>{title(d.name)}</option>)}</select></label>
  );
  const count = (kind: Row['kind']) => rows?.filter((r) => r.kind === kind).length ?? 0;
  const tally = ([['changed', 'بند تغییر کرده'], ['added', 'بند اضافه شده'], ['removed', 'بند حذف شده']] as const)
    .filter(([kind]) => count(kind)).map(([kind, text]) => `${fa(count(kind))} ${text}`).join('، ');
  const shown = rows?.filter((r) => all || r.kind !== 'same') ?? [];
  return (
    <>
      <h1>مقایسه‌ی دو نسخه</h1>
      <div className="versions">{pick(before, (v) => setPair([v, after]), 'نسخه‌ی قدیم')}{pick(after, (v) => setPair([before, v]), 'نسخه‌ی جدید')}</div>
      {!ready && <p>{before && before === after ? 'دو سند متفاوت انتخاب کنید.' : 'دو نسخه‌ی یک سند را انتخاب کنید تا تفاوت بندهایشان را ببینید.'}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {rows && <p className="tally" role="status">{tally || 'این دو نسخه هیچ تفاوتی ندارند.'}</p>}
      {rows && <p className="printed">{[before, after].map((id) => title(docs.find((d) => d.id === id)?.name ?? '')).join(' و ')}</p>}
      {rows && <button type="button" className="print" onClick={() => print()}>چاپ یا ذخیره‌ی PDF</button>}
      {rows && count('same') > 0 && <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />بندهای بدون تغییر را هم نشان بده</label>}
      <ol className="plain">{shown.map((row, i) => {
        const clause = row.kind === 'removed' ? row.before : row.after;
        const from = 'pieces' in row && row.before.label !== row.after.label && row.before.label;
        return (
          <li key={i} className={`row ${row.kind}`}><h3>{clause.label ?? `صفحه‌ی ${fa(clause.page)}`} <span>{KIND[row.kind]}{from && ` (در نسخه‌ی قدیم: ${from})`}</span></h3>
            <p className="body">{'pieces' in row ? row.pieces.map(([kind, text], k) => (kind === 'same' ? text : kind === 'added' ? <ins key={k}>{text}</ins> : <del key={k}>{text}</del>)) : row.kind === 'added' ? <ins>{clause.text}</ins> : <del>{clause.text}</del>}</p></li>
        );
      })}</ol>
    </>
  );
}
