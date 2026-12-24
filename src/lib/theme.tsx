import { createContext, useContext, useEffect, useLayoutEffect, useState, ReactNode } from 'react';

type Theme = 'light' | 'dark';
interface ThemeCtx {
  theme: Theme;
  toggle: () => void;
  setTheme: (t: Theme) => void;
  /** The map home keeps a look of its own (dark until changed); the shell says when it is open. */
  setOnMap: (on: boolean) => void;
}
const MAP_KEY = 'kivu-map-theme';

const Ctx = createContext<ThemeCtx | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    const saved = localStorage.getItem('kivu-theme') as Theme | null;
    return saved ?? 'light';
  });

  const [mapTheme, setMapTheme] = useState<Theme>(() => (localStorage.getItem(MAP_KEY) === 'light' ? 'light' : 'dark'));
  // Someone who has the map home starts in its look, so the page never flashes white first.
  const [onMap, setOnMap] = useState(() => window.location.pathname === '/' && localStorage.getItem(MAP_KEY) !== null);
  const shown = onMap ? mapTheme : theme;

  useLayoutEffect(() => { document.documentElement.classList.toggle('dark', shown === 'dark'); }, [shown]);
  useEffect(() => { localStorage.setItem('kivu-theme', theme); }, [theme]);
  useEffect(() => { if (onMap) localStorage.setItem(MAP_KEY, mapTheme); }, [onMap, mapTheme]);

  const setTheme = (t: Theme) => (onMap ? setMapTheme : setThemeState)(t);
  const toggle = () => setTheme(shown === 'light' ? 'dark' : 'light');

  return <Ctx.Provider value={{ theme: shown, toggle, setTheme, setOnMap }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
