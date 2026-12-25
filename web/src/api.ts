import type { Statement } from '../../core/answer.ts';
import type { Clause } from '../../core/clauses.ts';
import type { Row } from '../../core/compare.ts';
import type { Fact } from '../../core/facts.ts';
import type { Hit } from '../../core/search.ts';
import type { Span } from '../../core/text.ts';

declare const __DEMO__: boolean;
export const DEMO = __DEMO__;

export interface Me { name: string; role: 'admin' | 'editor' | 'reader'; editor: boolean; model: string | null }
export interface Summary { id: string; name: string; folder: string; size: number; added: number; by: string; pages: number; clauses: number; tags: string[]; ocr: boolean }
export interface FullDoc extends Summary { text: (Clause & { facts: Fact[] })[] }
export type FoundHit = Hit & { name: string };
export interface Answer { hits: FoundHit[]; statements: Statement[] | null; error?: string }
export interface FoundFact { doc: string; name: string; clause: number; label: string | null; page: number; text: string; type: Fact['type']; span: Span; date: string | null }

export interface Folder { id: string; name: string; everyone: boolean; members?: number[] }
export type Role = Me['role'];
export interface Person { id: number; name: string; role: Role; active: boolean }
export interface Activity { at: number; user: string; action: string; target: string }
export type FolderBody = { name: string; everyone: boolean; members: number[] };

export class ApiError extends Error {}
let send: (path: string, init: RequestInit) => Promise<Response> = (path, init) => fetch(path, init);
export async function startDemo() { if (__DEMO__) send = (await import('./demo.ts')).send; }

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const form = body instanceof FormData;
  let response: Response;
  try {
    response = await send(path, { method, ...(body !== undefined && { body: form ? body : JSON.stringify(body) }), ...(!form && body !== undefined && { headers: { 'Content-Type': 'application/json' } }) });
  } catch { throw new ApiError('offline'); }
  if (!response.ok) throw new ApiError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? 'server');
  return response;
}
const json = async <T>(...args: Parameters<typeof call>) => (await call(...args)).json() as Promise<T>;

export const api = {
  me: () => json<Me>('GET', '/api/me'),
  login: (name: string, password: string) => json<object>('POST', '/api/login', { name, password }),
  logout: () => json<object>('POST', '/api/logout'),
  documents: () => json<Summary[]>('GET', '/api/documents'),
  document: (id: string) => json<FullDoc>('GET', `/api/documents/${id}`),
  remove: (id: string) => json<object>('DELETE', `/api/documents/${id}`),
  upload: (file: File, folder: string) => { const form = new FormData(); form.set('file', file); form.set('folder', folder); return json<Summary>('POST', '/api/documents', form); },
  edit: (id: string, change: { name?: string; tags?: string[] }) => json<Summary>('PATCH', `/api/documents/${id}`, change),
  history: () => json<{ question: string; at: number }[]>('GET', '/api/history'),
  clearHistory: () => json<object>('DELETE', '/api/history'),
  move: (id: string, folder: string) => json<Summary>('PATCH', `/api/documents/${id}`, { folder }),
  folders: () => json<Folder[]>('GET', '/api/folders'),
  addFolder: (body: FolderBody) => json<Folder>('POST', '/api/folders', body),
  saveFolder: (id: string, body: FolderBody) => json<Folder>('PATCH', `/api/folders/${id}`, body),
  removeFolder: (id: string) => json<object>('DELETE', `/api/folders/${id}`),
  people: () => json<Person[]>('GET', '/api/users'),
  addPerson: (name: string, password: string, role: Role) => json<Person>('POST', '/api/users', { name, password, role }),
  savePerson: (id: number, change: { role?: Role; active?: boolean; password?: string }) => json<Person>('PATCH', `/api/users/${id}`, change),
  feed: () => json<{ active: boolean }>('GET', '/api/feed'),
  makeFeed: () => json<{ url: string }>('POST', '/api/feed'),
  dropFeed: () => json<object>('DELETE', '/api/feed'),
  activity: () => json<Activity[]>('GET', '/api/events'),
  changePassword: (current: string, password: string) => json<object>('POST', '/api/password', { current, password }),
  ask: (question: string, docs: string[]) => json<Answer>('POST', '/api/ask', { question, docs }),
  facts: () => json<FoundFact[]>('GET', '/api/facts'),
  compare: (before: string, after: string) => json<Row[]>('GET', `/api/compare?${new URLSearchParams({ before, after })}`),
  async download(path: string, name: string) {
    const url = URL.createObjectURL(await (await call('GET', path)).blob());
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

const ERRORS: Record<string, string> = {
  offline: 'ارتباط با سرور برقرار نشد. اتصال را بررسی کنید و دوباره امتحان کنید.',
  login: 'نام یا رمز درست نیست.',
  wait: 'چند بار رمز اشتباه وارد شد. پنج دقیقه‌ی دیگر دوباره امتحان کنید.',
  type: 'فقط PDF، Word (docx)، txt و md خوانده می‌شود.',
  too_big: 'این فایل از ۲۵ مگابایت بزرگ‌تر است.',
  too_long: 'این سند خیلی بلند است. آن را به چند فایل تقسیم کنید.',
  no_text: 'در این فایل متنی نبود. اگر اسکن است، اول آن را با یک برنامه‌ی OCR به متن تبدیل کنید.',
  damaged: 'این فایل باز نشد؛ شاید خراب است.',
  password: 'این PDF رمز دارد. نسخه‌ی بدون رمز را اضافه کنید.',
  busy: 'سرور مشغول درخواست قبلی است. کمی بعد دوباره امتحان کنید.',
  readers: 'فقط ویرایشگرها می‌توانند سند اضافه یا حذف کنند.',
  gone: 'این سند دیگر وجود ندارد.',
  duplicate: 'این فایل قبلاً اضافه شده است.',
  admins: 'این کار فقط از مدیر برمی‌آید.',
  exists: 'این نام قبلاً استفاده شده است.',
  self: 'نقش و وضعیت خودتان را نمی‌توانید تغییر دهید.',
  not_empty: 'این پوشه خالی نیست.',
  public: 'پوشه‌ی همگانی تغییر نمی‌کند.',
};
export const message = (error: unknown) => (error instanceof ApiError && ERRORS[error.message]) || 'انجام نشد. دوباره امتحان کنید.';
