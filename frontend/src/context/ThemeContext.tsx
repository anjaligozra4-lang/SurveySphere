import { createContext, useContext, useEffect, useState } from 'react';

export type AppTheme = 'light' | 'dark';

export interface ThemeMeta {
  id: AppTheme;
  name: string;
  description: string;
  swatches: [string, string, string];
}

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'light',
    name: 'Warm Mineral Light',
    description:
      'Warm off-white translucent surfaces, deep mineral charcoal text, and restrained teal accents.',
    swatches: ['#FAF7F2', '#0D1B2A', '#0F8B8D'],
  },
  {
    id: 'dark',
    name: 'Mineral Charcoal Dark',
    description:
      'Deep mineral charcoal & midnight navy depth with atmospheric thermal lighting and luminous teal.',
    swatches: ['#0F131A', '#172030', '#2CB8B3'],
  },
];

const THEME_STORAGE_KEY = 'surveysphere_theme';

interface ThemeContextValue {
  theme: AppTheme;
  setTheme: (next: AppTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function normalizeTheme(raw: string | null): AppTheme {
  if (raw === 'dark' || raw === 'midnight-lime') return raw === 'dark' ? 'dark' : 'light';
  if (raw === 'light' || raw === 'ivory-forest') return 'light';
  return 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(() =>
    normalizeTheme(localStorage.getItem(THEME_STORAGE_KEY))
  );

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const setTheme = (next: AppTheme) => setThemeState(next);
  const toggleTheme = () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
