/** The frame around every view: navigation, the theme switch and who is signed in. */
import { useEffect, useState, type ReactNode } from 'react';

export const VIEWS = {
  '': ['خانه', 'M4 11l8-7 8 7v9h-5v-6H9v6H4z'],
  ask: ['پرسش', 'M5 5h14v11H10l-5 4z M9 9h6 M9 12h4'],
  documents: ['سندها', 'M7 3h7l4 4v14H7z M14 3v4h4 M10 12h5 M10 16h5'],
  facts: ['مهلت‌ها', 'M5 6h14v14H5z M5 10h14 M9 3v5 M15 3v5'],
  compare: ['مقایسه', 'M4 5h6v14H4z M14 5h6v14h-6z M12 3v18'],
  settings: ['تنظیمات', 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4.5v5 M9 14.5v5'],
} as const;
export type View = keyof typeof VIEWS;

const current = (): View => {
  const name = location.hash.replace(/^#\/?/, '');
  return name in VIEWS ? (name as View) : '';
};
/** The view is in the address, so reload and the back button keep it. */
export function useView(): View {
  const [view, setView] = useState(current);
  useEffect(() => {
    const change = () => { setView(current()); scrollTo(0, 0); };
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  return view;
}
export const go = (view: View) => { location.hash = `/${view}`; };

export const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d={path} /></svg>
);

type Theme = 'light' | 'dark';
function saved(): Theme | null {
  try { return localStorage.getItem('theme') as Theme | null; } catch { return null; } // storage can be turned off
}
function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => saved() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return [theme, () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', next); } catch { /* then it lasts until the page is closed */ }
    setTheme(next);
  }] as const;
}

export function Shell({ view, who, settings, onLeave, children }: { view: View; who: string; settings: boolean; onLeave?: () => void; children: ReactNode }) {
  const [theme, toggle] = useTheme();
  const label = theme === 'dark' ? 'پوسته‌ی روشن' : 'پوسته‌ی تیره';
  return (
    <div className="shell">
      <aside className="rail">
        <p className="brand">سند</p>
        <nav aria-label="بخش‌ها">{(Object.keys(VIEWS) as View[]).filter((name) => name !== 'settings').map((name) => (
          <a key={name} href={`#/${name}`} aria-current={view === name ? 'page' : undefined}><Icon path={VIEWS[name][1]} /><span>{VIEWS[name][0]}</span></a>
        ))}</nav>
        <div className="account">
          <span className="who">{who}</span>
          <button type="button" onClick={toggle} aria-label={label} title={label}><Icon path={theme === 'dark' ? 'M12 8a4 4 0 100 8 4 4 0 000-8z M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5L19 19 M19 5l-1.5 1.5 M6.5 17.5L5 19' : 'M20 14a8 8 0 01-10-10 8 8 0 1010 10z'} /></button>
          {settings && <a href="#/settings" aria-label="تنظیمات" title="تنظیمات" aria-current={view === 'settings' ? 'page' : undefined}><Icon path={VIEWS.settings[1]} /></a>}
          {onLeave && <button type="button" onClick={onLeave}>خروج</button>}
        </div>
      </aside>
      <main>{children}</main>
    </div>
  );
}
