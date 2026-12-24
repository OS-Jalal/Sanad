import type { ReactNode } from 'react';
import type { Span } from '../../core/text.ts';

export const fa = (n: number) => n.toLocaleString('fa-IR');
export const title = (name: string) => name.replace(/\.(pdf|docx|txt|md)$/i, '');
export const day = (date: string | number) => new Date(date).toLocaleDateString('fa-IR', { day: 'numeric', month: 'long', year: 'numeric', ...(typeof date === 'string' && { timeZone: 'UTC' }) });
export const size = (bytes: number) => (bytes < 1e6 ? `${fa(Math.max(1, Math.round(bytes / 1000)))} کیلوبایت` : `${fa(Math.round(bytes / 1e5) / 10)} مگابایت`);

/** Text with some parts marked. Parts may touch or overlap. */
export function Marked({ text, spans, as: Tag = 'mark' }: { text: string; spans: Span[]; as?: 'mark' | 'u' }) {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (b <= end) continue;
    parts.push(text.slice(end, Math.max(a, end)), <Tag key={a}>{text.slice(Math.max(a, end), b)}</Tag>);
    end = b;
  }
  return <>{parts}{text.slice(end)}</>;
}
export interface Place { doc: string; clause: string | null; page: number; quote: string }
/** The tab that leads from a statement to its place in the document. */
export function Source({ name, label, page, onOpen }: { name: string; label: string | null; page: number; onOpen: () => void }) {
  return <button type="button" className="source" onClick={onOpen}><b>{label ?? 'متن'}</b><span>{title(name)}</span><span>صفحه‌ی {fa(page)}</span></button>;
}
